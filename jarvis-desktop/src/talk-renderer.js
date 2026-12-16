/* JARVIS talk panel (renderer side). Founder ruling 2026-12-01, #1913.
 *
 * Tap Talk, speak (pauses are fine), tap Done. The words appear as text, then go
 * to JARVIS through the same ask() as typed words (V-2). JARVIS answers on screen
 * and George says it aloud. Stop always stops. A brief opens in Claude Code only
 * when Kelly clicks, and he presses Send there (V-1).
 *
 * The microphone opens only after MAIN's talk gate grants it, and only between
 * Kelly's tap on Talk and his tap on Done (or Cancel, Stop, Escape, or the
 * two-minute limit). No wake word, nothing listens in the background
 * (tap to talk: Kelly's ruling, 2026-12-10, replacing hold to talk).
 */
'use strict';

(function () {
  const api = window.jarvis;
  const TARGET_RATE = 16000;
  // The most one message may hold. Must equal MAX_TEXT in talk/talk-controller.js
  // (a test checks). Nothing is ever cut: longer text is not sent, and Kelly is
  // told before sending (founder, 2026-12-07).
  const MAX_TEXT = 150000;
  const SHOW_COUNT_FROM = 2000;
  const LONG_TURN = 1500;      // a longer turn shows its start, with "Show all"
  const n = (v) => Number(v).toLocaleString('en-US');
  const overLimit = (text) => String(text || '').trim().length > MAX_TEXT;
  function countNotice(text) {
    const len = String(text || '').trim().length;
    if (len > MAX_TEXT) return { bad: true, text: `This is ${n(len)} characters. JARVIS can take up to ${n(MAX_TEXT)} at once, so it won't send. Shorten it or send it in parts.` };
    if (len > SHOW_COUNT_FROM) return { bad: false, text: `${n(len)} characters. All of it will be sent; nothing is cut.` };
    return { bad: false, text: '' };
  }

  const T = {
    presentFrom: null,
    gate: { state: 'idle', listen_allowed: true, speech_alive: false, note: null },
    avail: null,
    turns: [],
    micOpen: false,    // between his tap on Talk and Done/Cancel/Stop (tap to talk, 12-10)
    waitingForStop: false,
    rec: null,          // { stream, ctx, src, proc, chunks, rate, startedAt, listenId }
    busy: false,
    status: '',
    error: '',
    typed: '',
    pending: null,     // Kelly's words while JARVIS is thinking about them
    lastCount: -1,
    follow: true,   // at the newest message: keep following it (Kelly, 12-10)
    loaded: false,
    work: { now: [], decisions: [], items: [], status: { now: 'unknown', decisions: 'unknown' } },   // shared with JARVIS in Claude Code; changed only by MAIN
    resolved: new Set(),                          // item ids handed to Claude Code in this window
  };

  const esc = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

  // Only what is not working is shown; the machinery stays out of the way.
  function problemsHtml() {
    const out = [];
    if (T.gate.state === 'stop_unconfirmed') out.push('I could not confirm George stopped, so the microphone stays off. Close and reopen JARVIS if this lasts.');
    const a = T.avail;
    if (a && a.mind && !a.mind.ready) out.push(`I can't think right now: ${a.mind.reason || 'not ready'}.`);
    if (a && a.ears && !a.ears.ready) out.push(`Voice input isn't available: ${a.ears.reason || 'not ready'}. Typing works.`);
    return out.map((m) => `<div class="callout slate">${esc(m)}</div>`).join('');
  }

  // The shared work list, kept by JARVIS in Claude Code. Each item once, with
  // its state (founder, 2026-12-06: "organize this better"). The renderer
  // never writes it; Resolve and Record this send only ids MAIN issued.
  // A date Kelly can read: "today 16:46", or "Dec 7, 16:46".
  function whenText(iso) {
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return '';
    const hm = d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
    return d.toDateString() === new Date().toDateString() ? `today ${hm}` : `${d.toLocaleDateString([], { month: 'short', day: 'numeric' })}, ${hm}`;
  }

  function workHtml() {
    const w = T.work || { now: [], decisions: [], items: [], status: {} };
    // Not knowing is never shown as calm (founder review, 2026-12-06).
    if (w.status?.now === 'unknown') return '';   // still loading
    if (w.status?.now === 'unreadable') {
      return `<div class="callout bad talkWork">I can't read the shared work list right now, so I don't know what is in progress. This is not the same as nothing happening.</div>`;
    }
    if (!w.now.length && !w.decisions.length) return '';
    // Resolve hands one item to JARVIS in Claude Code (founder, 2026-12-06).
    // Running and done items have nothing to resolve.
    const item = (it) => {
      const m = /^\[([^\]]{1,30})\]\s*(.*)$/.exec(it.text);
      const state = m ? m[1].trim().toLowerCase().replace(/[^a-z]+/g, '-') : '';
      const label = m ? `<span class="workState ${esc(state)}">${esc(m[1])}</span> ${esc(m[2])}` : esc(it.text);
      // Only work not yet started can be resolved: ready, needs you, or no
      // state. MAIN applies the same rule (review of #2595).
      const canResolve = Boolean(it.id && it.resolvable === true);
      const action = !canResolve ? ''
        : T.resolved.has(it.id)
          ? `<span class="workSent">Sent to Claude Code. If no new box appeared there, click again.</span><button class="btn subtle workResolve" data-talk="resolve" data-item="${esc(it.id)}">Resolve again</button>`
          : `<button class="btn subtle workResolve" data-talk="resolve" data-item="${esc(it.id)}">Resolve</button>`;
      return `<li><span class="workText">${label}</span>${action}</li>`;
    };
    const list = (w.items && w.items.length ? w.items : w.now.map((text) => ({ id: null, text })));
    const now = list.length ? `<ul class="workList">${list.map(item).join('')}</ul>` : '<div class="muted">Nothing in progress.</div>';
    const dec = w.decisions.length
      ? `<details class="talkBriefMore" data-keep="decisions"><summary>Your decisions (${w.decisions.length})</summary><ul class="workList">${w.decisions.map((x) => `<li>${esc(x.replace(/\s*NOT YET RECORDED\.?\s*$/i, ''))}</li>`).join('')}</ul></details>`
      : '';
    const needs = w.needs_you ? ` · <b class="workNeeds">${w.needs_you} need${w.needs_you === 1 ? 's' : ''} you</b>` : '';
    const sec = w.security ? ` · ${w.security} security or safety` : '';
    const when = w.updated ? ` · updated ${esc(whenText(w.updated))}` : '';
    const cut = w.cut ? '<div class="callout bad">The work list is longer than JARVIS Desktop reads. Items past this point are not shown.</div>' : '';
    return `<details class="talkWork" ${T.workOpen ? 'open' : ''}><summary><b>Work in progress</b> <span class="muted">· ${w.now.length} item${w.now.length === 1 ? '' : 's'}${needs}${sec}${when}</span></summary>${now}${cut}${dec}</details>`;
  }

  // One reply is one plain answer (2026-12-06). Choices show only when JARVIS
  // offers a real one; a brief card shows once, on the latest reply that has it.
  function replyHtml(t, showBrief = true) {
    const r = t.reply;
    const answer = esc(r.answer).split(/\n{2,}/).map((p) => `<p>${p}</p>`).join('');
    const opts = r.options.length
      ? `<div class="talkOptions">${r.options.map((o, i) => `<button class="btn ${i === 0 ? 'primary' : ''}" data-talk="choose" data-label="${esc(o.label)}" title="${esc(o.detail)}" ${T.busy ? 'disabled' : ''}>${esc(o.label)}</button>`).join('')}<span class="muted talkOptionsHint">Nothing is decided by clicking: a choice goes into your message box for you to send.</span></div>`
      : '';
    // A decision is only written down when Kelly clicks "Record this"
    // (founder decision 2026-12-06: "Yes, click to record").
    const decision = r.decision && t.decision_id
      ? `<div class="talkDecision"><span class="talkLabel">Decision heard</span> ${esc(r.decision)}
          ${t.recorded
            ? '<div class="rowMeta">Written down on this Mac. Not yet in the project record.</div>'
            : `<div class="actions"><button class="btn subtle" data-talk="record" data-decision="${esc(t.decision_id)}" ${T.busy ? 'disabled' : ''}>Record this</button></div>`}
        </div>`
      : '';
    const brief = r.brief && t.brief_id && showBrief
      ? `<div class="talkBrief"><b>Ready for Claude Code: ${esc(r.brief.title)}</b>
          <div>${esc(r.brief.objective)}</div>
          <details class="talkBriefMore" data-keep="brief-${esc(t.brief_id)}"><summary>Details</summary>
            <div><span class="talkLabel">Scope</span> ${esc(r.brief.scope)}</div>
            <div><span class="talkLabel">Will not</span> ${esc(r.brief.exclusions.join(' · '))}</div>
            <div><span class="talkLabel">Done when</span> ${esc(r.brief.done_when)}</div>
            <div><span class="talkLabel">Who does it</span> ${esc(r.brief.tier)}${r.brief.worker ? ` — ${esc(r.brief.worker)}` : ''}</div>
          </details>
          <div class="actions"><button class="btn primary" data-talk="open-brief" data-brief="${esc(t.brief_id)}">Open in Claude Code</button></div>
          <div class="rowMeta">${t.opened ? '<b>Sent to Claude Code.</b> If no new box appeared there, click Open in Claude Code again. Nothing runs until you press Send there.' : 'Nothing runs until you press Send in Claude Code.'}</div>
        </div>`
      : '';
    return `<div class="talkAnswer">${answer}</div>${decision}${opts}${brief}`;
  }

  // A long turn draws only its start until opened, so the panel stays quick.
  // It is always kept whole, and JARVIS received all of it.
  function kellyText(t, key, answered) {
    const text = String(t.text || '');
    if (text.length <= LONG_TURN || !key) return esc(text);
    const open = openNow.has(key);
    const said = answered ? 'JARVIS read all of it' : 'kept whole';
    return `${open ? '' : `${esc(text.slice(0, 600))}…`}<details class="talkLong" data-keep="${esc(key)}"${open ? ' open' : ''}><summary>${open ? 'Show less' : 'Show all'} · ${n(text.length)} characters, ${said}</summary>${open ? `<div class="talkLongText" data-scroll="${esc(key)}">${esc(text)}</div>` : ''}</details>`;
  }

  function turnHtml(t, showBrief = true, key = null, answered = false) {
    if (t.who === 'kelly') return `<div class="turn kelly"><div class="turnText">${kellyText(t, key, answered)}</div>${t.heard ? '<div class="turnWho">heard by voice</div>' : ''}</div>`;
    if (t.reply) return `<div class="turn jarvis"><div class="turnWho">JARVIS</div><div class="turnText">${replyHtml(t, showBrief)}</div></div>`;
    return `<div class="turn jarvis"><div class="turnWho">JARVIS</div><div class="turnText">${esc(t.text)}</div></div>`;
  }

  function threadHtml() {
    const lastFor = new Map();
    T.turns.forEach((t, i) => { if (t.brief_id) lastFor.set(t.brief_id, i); });
    // Kelly's long turn says "JARVIS read all of it" only when a reply follows it.
    // Presentation mode: the conversation from before it began is not drawn.
    const from = T.presentFrom === null || T.presentFrom === undefined ? 0 : Math.min(T.presentFrom, T.turns.length);
    const parts = T.turns.map((t, i) => turnHtml(t, !t.brief_id || lastFor.get(t.brief_id) === i, `long-${i}-${String(t.text || '').length}`, Boolean(T.turns[i + 1]?.reply))).slice(from);
    if (from > 0) parts.unshift('<div class="talkPresenting">Presenting · earlier conversation is kept off screen</div>');
    // The pending turn has the key it will keep once saved, so an open one stays open.
    if (T.pending) parts.push(turnHtml({ who: 'kelly', text: T.pending.text, heard: T.pending.heard }, true, `long-${T.turns.length}-${T.pending.text.length}`));
    const thinking = T.pending || ['transcribing', 'thinking'].includes(T.gate.state);
    if (thinking) parts.push(`<div class="turn jarvis pending"><div class="turnWho">JARVIS</div><div class="turnText muted">${T.gate.state === 'transcribing' ? 'Writing down what you said…' : 'Thinking…'}</div></div>`);
    if (!parts.length) return '<div class="empty">Ask anything. For example: “Bring me up to date.” or “Where are we with Writer\'s Studio?”</div>';
    return parts.join('');
  }

  // A redraw keeps what Kelly was doing: open sections stay open, the focused
  // control keeps focus, and the caret and selection stay put. A redraw never
  // happens in the middle of typing with an input method (review of #2595).
  let composing = false;
  let renderAfterComposing = false;
  let openNow = new Set();     // details[data-keep] open at this redraw
  const focusKey = (n) => {
    if (!n || !n.getAttribute) return null;
    if (n.id) return `#${n.id}`;
    const d = n.dataset || {};
    return d.talk ? `${d.talk}|${d.item || d.decision || d.brief || d.label || ''}` : null;
  };
  function findByKey(root, key) {
    if (!key) return null;
    if (key.startsWith('#')) return document.getElementById(key.slice(1));
    return [...root.querySelectorAll('[data-talk]')].find((n) => focusKey(n) === key) || null;
  }

  // The voice's real state, for the cockpit's orb: listening, thinking or
  // speaking, or idle (the orb then shows nothing). Never guessed.
  const voiceListeners = new Set();
  let lastVoice = 'idle';
  function voiceState() {
    if (T.gate.state === 'speaking' || T.gate.speech_alive) return 'speaking';
    if (T.rec || T.micOpen || T.gate.state === 'listening') return 'listening';
    if (T.pending || T.busy || ['transcribing', 'thinking'].includes(T.gate.state)) return 'thinking';
    return 'idle';
  }
  // The conversation's place (Kelly, 2026-12-10): open at the newest message;
  // follow new replies while he is at the bottom; while he reads earlier
  // messages, keep his place and never pull him down; a small arrow takes him
  // back to the latest. Only the cockpit's thread scrolls in its own box.
  const NEAR_BOTTOM = 48;
  function threadBox() { return document.querySelector('.cockpit #talkPanel .workTurns'); }
  function atBottom(box) { return box.scrollHeight - box.scrollTop - box.clientHeight <= NEAR_BOTTOM; }
  function showLatest() {
    const box = threadBox();
    const b = document.querySelector('.cockpit #talkPanel .talkLatest');
    if (b) b.hidden = !box || T.follow || box.scrollHeight <= box.clientHeight + 1;
  }
  function onThreadScroll(e) {
    // A redraw replaces the box; the old one, now off the page, still reports a
    // last scroll (to 0, which reads as "at the bottom"). Only the live box counts.
    if (e.currentTarget !== threadBox()) return;
    T.follow = atBottom(e.currentTarget); showLatest();
  }
  function settle() {
    const box = threadBox();
    if (box && T.follow) box.scrollTop = box.scrollHeight;
    showLatest();
  }

  function render() {
    const v = voiceState();
    if (v !== lastVoice) { lastVoice = v; voiceListeners.forEach((cb) => { try { cb(v); } catch { /* a listener never breaks the conversation */ } }); }
    const el = document.getElementById('talkPanel');
    if (!el) return;
    // Listening, speaking, busy and errors always draw at once, so Stop is
    // never hidden (V-2); only a quiet update waits for the input method.
    const urgent = Boolean(T.rec || T.busy || T.error || T.gate.state === 'speaking' || T.gate.speech_alive);
    if (composing && !urgent) { renderAfterComposing = true; return; }
    const active = el.contains(document.activeElement) ? document.activeElement : null;
    const activeKey = focusKey(active);
    const hadFocus = Boolean(active && active.id === 'talkTyped');
    const selStart = hadFocus ? active.selectionStart : 0;
    const selEnd = hadFocus ? active.selectionEnd : 0;
    const openKeys = new Set([...el.querySelectorAll('details[data-keep][open]')].map((d) => d.dataset.keep));
    openNow = openKeys;
    const typedBox = document.getElementById('talkTyped');
    const typedScroll = typedBox ? typedBox.scrollTop : 0;
    // The conversation scrolls inside its own box in the cockpit; a redraw
    // replaces that box, so keep where Kelly was reading (founder, 2026-12-09).
    const turnsScroll = el.querySelector('.workTurns')?.scrollTop || 0;
    const longScroll = new Map([...el.querySelectorAll('.talkLongText[data-scroll]')].map((d) => [d.dataset.scroll, d.scrollTop]));
    const notice = countNotice(T.typed);
    const listening = Boolean(T.rec);
    const canPress = !T.busy || listening;
    const speaking = T.gate.state === 'speaking' || T.gate.speech_alive;
    const count = T.turns.length + (T.pending ? 1 : 0);
    // In the cockpit the work list is drawn beside the conversation, not in it.
    const inCockpit = Boolean(el.closest('.cockpit'));
    el.innerHTML = `<section class="talkPanel talkSimple">
      ${inCockpit ? '' : '<div class="talkTop"><button class="btn subtle" data-talk="forget" title="Start over: clears this conversation on this Mac">New chat</button></div>'}
      ${inCockpit ? '' : workHtml()}
      <div class="workTurns">${threadHtml()}</div>
      ${inCockpit ? '<button class="talkLatest" data-talk="latest" hidden aria-label="Go to the latest message" title="Go to the latest message"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 5v14M6 13l6 6 6-6"/></svg></button>' : ''}
      ${T.error ? `<div class="callout bad">${esc(T.error)}</div>` : ''}
      ${T.gate.note ? `<div class="callout slate">${esc(T.gate.note)}</div>` : ''}
      ${problemsHtml()}
      ${listening ? `<div class="talkListening" role="status"><span class="micLight on" aria-hidden="true"></span>Listening. Take your time; tap Done when you have finished.<span class="talkElapsed" aria-hidden="true">${elapsed()}</span></div>` : ''}
      <div class="talkComposer">
        <textarea id="talkTyped" rows="2" placeholder="Talk to JARVIS…" aria-label="Message to JARVIS" aria-describedby="talkCount">${esc(T.typed)}</textarea>
        <button class="talkMic ${listening ? 'on' : ''}" data-talk="talk" ${canPress ? '' : 'disabled'} aria-pressed="${listening}" title="${listening ? 'Done: send what you said' : 'Tap to talk, tap Done when finished'}">${listening ? 'Done' : 'Talk'}</button>
        ${listening ? '<button class="btn subtle talkCancel" data-talk="cancel-listen" title="Stop listening and send nothing">Cancel</button>' : ''}
        ${speaking || T.busy ? '<button class="btn talkStop" data-talk="stop">Stop</button>' : `<button class="btn primary" data-talk="send" ${T.busy || notice.bad ? 'disabled' : ''}>Send</button>`}
      </div>
      <div id="talkCount" class="talkCount${notice.bad ? ' bad' : ''}" aria-live="polite">${esc(notice.text)}</div>
      <div class="talkFoot"><span class="muted">Enter sends · Shift+Enter for a new line · This conversation is kept on this Mac. Your briefs stay in Soullab's Akashic.</span></div>
    </section>`;
    for (const d of el.querySelectorAll('details[data-keep]')) if (openKeys.has(d.dataset.keep)) d.open = true;
    const turnsAgain = el.querySelector('.workTurns');
    if (turnsAgain) {
      turnsAgain.scrollTop = turnsScroll;
      if (inCockpit) turnsAgain.addEventListener('scroll', onThreadScroll, { passive: true });
    }
    for (const d of el.querySelectorAll('.talkLongText[data-scroll]')) if (longScroll.has(d.dataset.scroll)) d.scrollTop = longScroll.get(d.dataset.scroll);
    const again = findByKey(el, activeKey);
    if (again && !again.disabled) {
      again.focus({ preventScroll: true });
      if (hadFocus) { try { again.setSelectionRange(selStart, selEnd); } catch { /* ignore */ } }
    }
    // After the caret, so a long text in the box stays where Kelly was reading.
    const typedAgain = document.getElementById('talkTyped');
    if (typedAgain) typedAgain.scrollTop = typedScroll;
    const grew = count !== T.lastCount;
    T.lastCount = count;
    if (inCockpit) settle();
    else if (grew) {
      // Work view (the page scrolls): show the newest turn from its first line.
      const last = el.querySelector('.workTurns > .turn:last-child');
      if (last) last.scrollIntoView({ block: 'start' });
    }
  }

  async function loadConversation() {
    try {
      const c = await api.talk('conversation');
      if (c && Array.isArray(c.turns)) T.turns = c.turns;
    } catch { /* keep what is shown */ }
  }

  const workListeners = new Set();
  function applyWork(w) {
    if (!w || !Array.isArray(w.now) || !Array.isArray(w.decisions)) return;
    const items = Array.isArray(w.items)
      ? w.items.filter((it) => it && typeof it.id === 'string' && typeof it.text === 'string').map((it) => ({ id: it.id, text: it.text, resolvable: it.resolvable === true }))
      : [];
    const st = w.status && typeof w.status === 'object' ? w.status : {};
    const ok = (v) => (['ok', 'missing', 'unreadable'].includes(v) ? v : 'unreadable');
    const count = (v) => (Number.isInteger(v) && v >= 0 ? v : 0);
    const updated = typeof w.updated === 'string' && !Number.isNaN(Date.parse(w.updated)) ? w.updated : null;
    T.work = { now: w.now.map(String), decisions: w.decisions.map(String), items, needs_you: count(w.needs_you), security: count(w.security), updated, cut: Boolean(w.cut && w.cut.now), status: { now: ok(st.now), decisions: ok(st.decisions) } };
    // The cockpit (Stage 2) draws from this same list, the one truth both
    // views read; it is told whenever the list changes.
    for (const cb of workListeners) { try { cb(T.work); } catch { /* a listener never breaks the talk */ } }
  }

  async function loadWork() {
    try {
      applyWork(await api.talk('work'));
    } catch { T.work = { ...T.work, status: { now: 'unreadable', decisions: 'unreadable' } }; }
  }

  async function refreshAvailability() {
    try { T.avail = await api.talk('availability'); } catch { T.avail = null; }
    render();
  }

  // ---- the one door for words (V-2) ----------------------------------------
  async function ask(text, heard) {
    const words = String(text || '').trim();
    if (!words || T.busy) return;
    T.pending = { text: words, heard: Boolean(heard) };
    T.follow = true;   // he just spoke: show his words and the reply
    T.error = ''; T.busy = true; render();
    try {
      const r = await api.talk('ask', { text: words, heard: Boolean(heard), presentation: T.presentFrom !== null && T.presentFrom !== undefined });
      if (r && r.ok === false && !r.code) T.error = r.reason || 'JARVIS could not answer.';
      // Refused before anything was sent (too long, or JARVIS busy): the typed
      // words go back in the box, never lost (review of the long-text change).
      if (r && r.ok === false && !r.code && !heard && !T.typed) T.typed = words;
    } catch (e) {
      T.error = 'JARVIS could not answer.';
    } finally {
      await loadConversation();
      await loadWork();
      T.pending = null;
      T.busy = false; render();
    }
  }

  // ---- recording -------------------------------------------------------------
  function downsample(chunks, fromRate) {
    let len = 0; for (const c of chunks) len += c.length;
    const all = new Float32Array(len); let off = 0;
    for (const c of chunks) { all.set(c, off); off += c.length; }
    if (fromRate === TARGET_RATE) return all;
    const ratio = fromRate / TARGET_RATE;
    const out = new Float32Array(Math.floor(all.length / ratio));
    for (let i = 0; i < out.length; i++) {
      const start = Math.floor(i * ratio), end = Math.min(all.length, Math.floor((i + 1) * ratio));
      let sum = 0; for (let j = start; j < end; j++) sum += all[j];
      out[i] = end > start ? sum / (end - start) : 0;
    }
    return out;
  }

  function wavBytes(samples) {
    const buf = new ArrayBuffer(44 + samples.length * 2), v = new DataView(buf);
    const w = (o, s) => { for (let i = 0; i < s.length; i++) v.setUint8(o + i, s.charCodeAt(i)); };
    w(0, 'RIFF'); v.setUint32(4, 36 + samples.length * 2, true); w(8, 'WAVE'); w(12, 'fmt ');
    v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, 1, true);
    v.setUint32(24, TARGET_RATE, true); v.setUint32(28, TARGET_RATE * 2, true); v.setUint16(32, 2, true); v.setUint16(34, 16, true);
    w(36, 'data'); v.setUint32(40, samples.length * 2, true);
    for (let i = 0; i < samples.length; i++) { const s = Math.max(-1, Math.min(1, samples[i])); v.setInt16(44 + i * 2, s < 0 ? s * 0x8000 : s * 0x7fff, true); }
    return new Uint8Array(buf);
  }

  function releaseMic(rec) {
    try { rec.proc.port.onmessage = null; rec.proc.disconnect(); rec.src.disconnect(); } catch {}
    try { rec.stream.getTracks().forEach((t) => t.stop()); } catch {}
    try { rec.ctx.close(); } catch {}
  }

  // The on-device transcriber takes up to two minutes (whisper-stt MAX_SECONDS).
  // Near that, the turn finishes by itself and what he said is sent; the
  // microphone never stays open past it.
  const LISTEN_MAX_MS = 115000;
  let listenTimer = null;
  function elapsed() {
    const ms = T.rec ? Date.now() - T.rec.startedAt : 0;
    const sec = Math.floor(ms / 1000);
    return `${Math.floor(sec / 60)}:${String(sec % 60).padStart(2, '0')}`;
  }
  function tickListening() {
    if (!T.rec) { clearInterval(listenTimer); listenTimer = null; return; }
    const out = document.querySelector('.talkElapsed');
    if (out) out.textContent = elapsed();
    if (Date.now() - T.rec.startedAt >= LISTEN_MAX_MS) { T.micOpen = false; finishListening(); }
  }

  async function startListening() {
    const grant = await api.talk('listen-begin');
    if (!grant?.granted) {
      // Still speaking: stop first, and listen as soon as MAIN confirms quiet (gate 3).
      if (T.gate.speech_alive || T.gate.state === 'speaking' || T.gate.state === 'stopping') {
        T.waitingForStop = true; render();
        await api.talk('stop');
        return;
      }
      T.error = grant?.reason || 'JARVIS cannot listen right now.'; render();
      return;
    }
    if (!T.micOpen) { await api.talk('listen-cancel'); return; }
    let stream;
    try {
      stream = await navigator.mediaDevices.getUserMedia({ audio: { channelCount: 1, echoCancellation: true, noiseSuppression: true, autoGainControl: true } });
    } catch {
      await api.talk('listen-cancel');
      T.error = 'JARVIS could not open the microphone. Check System Settings → Privacy & Security → Microphone.'; render();
      return;
    }
    if (!T.micOpen) { stream.getTracks().forEach((t) => t.stop()); await api.talk('listen-cancel'); return; }
    // AudioWorklet, never ScriptProcessorNode: ScriptProcessor crashed the whole
    // renderer (black window) on Electron 28 / macOS as soon as the mic was wired.
    // The worklet is not connected to the speakers, so nothing is played back.
    const ctx = new AudioContext();
    let proc;
    try {
      await ctx.audioWorklet.addModule('talk-capture-worklet.js');
      proc = new AudioWorkletNode(ctx, 'jarvis-talk-capture');
    } catch {
      try { ctx.close(); } catch {}
      stream.getTracks().forEach((t) => t.stop());
      await api.talk('listen-cancel');
      T.error = 'JARVIS could not start listening. Try again, or type it instead.'; render();
      return;
    }
    const src = ctx.createMediaStreamSource(stream);
    const rec = { stream, ctx, src, proc, chunks: [], rate: ctx.sampleRate, startedAt: Date.now(), listenId: grant.listen_id };
    proc.port.onmessage = (e) => { if (e.data instanceof Float32Array) rec.chunks.push(e.data); };
    src.connect(proc);
    if (!T.micOpen) { releaseMic(rec); await api.talk('listen-cancel'); return; }
    T.rec = rec; T.error = '';
    clearInterval(listenTimer); listenTimer = setInterval(tickListening, 1000);
    render();
  }

  async function finishListening() {
    const rec = T.rec; if (!rec) return;
    T.rec = null;
    releaseMic(rec);
    if (Date.now() - rec.startedAt < 350) {
      await api.talk('listen-cancel');
      T.error = 'That was too short to hear. Tap Talk, speak, then tap Done.'; render();
      return;
    }
    const wav = wavBytes(downsample(rec.chunks, rec.rate));
    T.busy = true; render();
    let r;
    try { r = await api.talk('listen-end', { listen_id: rec.listenId, wav }); } catch { r = { ok: false, reason: 'JARVIS could not hear that.' }; }
    T.busy = false;
    if (!r?.ok) { T.error = r?.reason || 'JARVIS could not hear that.'; render(); return; }
    await ask(r.text, true);
  }

  // Tap to start, tap to finish. A pause in speech never ends the turn.
  async function tapTalk() {
    if (!T.micOpen) { T.micOpen = true; T.error = ''; await startListening(); return; }
    T.micOpen = false; T.waitingForStop = false;
    if (T.rec) await finishListening(); else { try { await api.talk('listen-cancel'); } catch {} render(); }
  }

  // Cancel: the microphone closes and nothing is sent.
  async function cancelListening() {
    T.micOpen = false; T.waitingForStop = false;
    if (T.rec) { const rec = T.rec; T.rec = null; releaseMic(rec); }
    try { await api.talk('listen-cancel'); } catch {}
    render();
  }

  async function stopAll() {
    T.waitingForStop = false; T.micOpen = false;
    if (T.rec) { const rec = T.rec; T.rec = null; releaseMic(rec); try { await api.talk('listen-cancel'); } catch {} }
    try { await api.talk('stop'); } catch {}
    render();
  }

  // ---- events ----------------------------------------------------------------
  // Talk / Done is an ordinary button: a click, Space or Enter taps it. Escape
  // stops everything (listening is cancelled, nothing is sent).
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') { stopAll(); return; }
  });
  // Closing the window ends the turn and closes the microphone.
  window.addEventListener('pagehide', () => { if (T.rec) { const rec = T.rec; T.rec = null; releaseMic(rec); } });

  document.addEventListener('click', async (e) => {
    const b = e.target.closest('[data-talk]'); if (!b) return;
    const act = b.dataset.talk;
    if (act === 'stop') { await stopAll(); return; }
    if (act === 'talk') { if (!b.disabled) await tapTalk(); return; }
    if (act === 'cancel-listen') { await cancelListening(); return; }
    if (act === 'latest') {
      T.follow = true; settle();
      // Back to the message box, with his words and caret as he left them.
      const ta = document.getElementById('talkTyped');
      if (ta) ta.focus({ preventScroll: true });
      return;
    }
    if (act === 'send') {
      const ta = document.getElementById('talkTyped');
      const text = ta ? ta.value : T.typed;
      if (overLimit(text)) { T.typed = text; updateCount(); return; }
      T.typed = ''; await ask(text, false); return;
    }
    if (act === 'record') {
      // Kelly's click is the only thing that writes a decision down.
      b.disabled = true;
      let r;
      try { r = await api.talk('record-decision', { decision_id: b.dataset.decision }); } catch { r = { ok: false }; }
      if (!r?.ok) T.error = r?.reason || 'That decision could not be written down.';
      await loadConversation(); await loadWork(); render(); return;
    }
    if (act === 'resolve') {
      // One click hands the item to JARVIS in Claude Code; Kelly presses Send there (V-1).
      const id = b.dataset.item;
      b.disabled = true;
      let r;
      try { r = await api.talk('resolve-item', { item_id: id }); } catch { r = { ok: false }; }
      if (r?.ok) T.resolved.add(id); else T.error = r?.reason || 'Could not open Claude Code.';
      await loadWork(); render(); return;
    }
    // Stage 1: an option only puts its words in the message box. Nothing is
    // sent, and nothing is decided, until Kelly sends it in their own words.
    if (act === 'choose') {
      const ta = document.getElementById('talkTyped');
      T.typed = String(b.dataset.label || '');
      if (ta) { ta.value = T.typed; ta.focus(); ta.setSelectionRange(T.typed.length, T.typed.length); }
      updateCount();
      return;
    }
    if (act === 'forget') {
      if (!window.confirm('Start over? This clears the conversation on this Mac. Your briefs stay in Soullab\'s Akashic; Start over doesn\'t remove them.')) return;
      T.turns = []; T.error = ''; if (T.presentFrom !== null && T.presentFrom !== undefined) T.presentFrom = 0; try { await api.talk('forget'); } catch {} render(); return;
    }
    if (act === 'open-brief') {
      // A click is the only approval (V-1/V-2). Kelly still presses Send in Claude Code.
      const r = await api.talk('open-brief', { brief_id: b.dataset.brief });
      if (r?.ok) await loadConversation(); else T.error = r?.reason || 'Could not open Claude Code.';
      render();
    }
  });
  document.addEventListener('compositionstart', (e) => { if (e.target?.id === 'talkTyped') composing = true; });
  document.addEventListener('compositionend', (e) => {
    if (e.target?.id !== 'talkTyped') return;
    composing = false;
    if (renderAfterComposing) { renderAfterComposing = false; render(); }
  });
  document.addEventListener('focusout', (e) => {
    if (e.target?.id !== 'talkTyped' || !composing) return;
    composing = false;   // a missed compositionend never freezes the panel
    if (renderAfterComposing) { renderAfterComposing = false; render(); }
  });
  // Typing never redraws the panel; only the character notice and Send change.
  function updateCount() {
    const c = document.getElementById('talkCount');
    const notice = countNotice(T.typed);
    if (c) { c.textContent = notice.text; c.classList.toggle('bad', notice.bad); }
    const send = document.querySelector('[data-talk="send"]');
    if (send) send.disabled = T.busy || notice.bad;
  }
  document.addEventListener('input', (e) => { if (e.target?.id === 'talkTyped') { T.typed = String(e.target.value || ''); updateCount(); } });
  // Opening or closing a long turn draws its full text only while open.
  // A redraw that only restores the same state never redraws again.
  document.addEventListener('toggle', (e) => {
    const d = e.target;
    if (d?.classList?.contains('talkLong') && d.open !== openNow.has(d.dataset.keep)) render();
  }, true);
  // Enter sends; Shift+Enter makes a new line.
  document.addEventListener('keydown', (e) => {
    if (e.target?.id !== 'talkTyped' || e.key !== 'Enter' || e.shiftKey || e.isComposing) return;
    e.preventDefault();
    const text = e.target.value;
    if (!String(text).trim() || T.busy) return;
    if (overLimit(text)) { T.typed = text; updateCount(); return; }
    T.typed = ''; ask(text, false);
  });

  api.onTalkState(async (s) => {
    if (s && s.work) applyWork(s.work);   // a live work-list update from MAIN
    T.gate = s || T.gate;
    if (T.waitingForStop && s?.listen_allowed) {
      T.waitingForStop = false;
      if (T.micOpen && !T.rec) { await startListening(); return; }
    }
    render();
  });

  window.JarvisTalk = {
    // The current work list, and a way to hear when it changes (Stage 2).
    work() { return T.work; },
    onWork(cb) { if (typeof cb === 'function') workListeners.add(cb); return () => workListeners.delete(cb); },
    refreshWork() { return loadWork().then(render); },
    // After the cockpit moves the conversation (a redraw), put it back in place.
    settle() { settle(); },
    voice() { return voiceState(); },
    onVoice(cb) { if (typeof cb === 'function') voiceListeners.add(cb); return () => voiceListeners.delete(cb); },
    // Words put in the message box for Kelly to send, or not. Nothing is sent.
    prefill(text) {
      T.typed = String(text || '');
      render();
      const ta = document.getElementById('talkTyped');
      if (ta) { ta.value = T.typed; ta.focus(); ta.setSelectionRange(T.typed.length, T.typed.length); }
      updateCount();
    },
    // Presentation mode (show-ready build): from now on, only what is said
    // while presenting is drawn, and JARVIS answers for the room.
    setPresentation(on) {
      const want = Boolean(on);
      const is = T.presentFrom !== null && T.presentFrom !== undefined;
      if (want === is) return;
      T.presentFrom = want ? T.turns.length : null;
      render();
    },
    mount() {
      render();
      if (!T.avail) refreshAvailability();
      if (!T.loaded) { T.loaded = true; Promise.all([loadConversation(), loadWork()]).then(render); }
      else loadWork().then(render);
    },
  };
  // A wider or taller window, or the serif face arriving, moves the bottom.
  window.addEventListener('resize', settle);
  if (document.fonts && document.fonts.ready) document.fonts.ready.then(settle).catch(() => {});
  // Work finished in Claude Code shows up when Kelly comes back to the window.
  window.addEventListener('focus', () => { if (document.getElementById('talkPanel')) loadWork().then(render); });
  document.addEventListener('toggle', (e) => { if (e.target?.classList?.contains('talkWork')) T.workOpen = e.target.open; }, true);
  api.talk('state').then((s) => { if (s) T.gate = s; render(); }).catch(() => {});
})();
