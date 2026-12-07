/* JARVIS talk panel (renderer side). Founder ruling 2026-12-01, #1913.
 *
 * Hold the button and speak; let go when done. The words appear as text, then go
 * to JARVIS through the same ask() as typed words (V-2). JARVIS answers on screen
 * and George says it aloud. Stop always stops. A brief opens in Claude Code only
 * when Kelly clicks, and he presses Send there (V-1).
 *
 * The microphone opens only after MAIN's talk gate grants it, and only while the
 * button is held. Nothing listens in the background.
 */
'use strict';

(function () {
  const api = window.jarvis;
  const TARGET_RATE = 16000;

  const T = {
    gate: { state: 'idle', listen_allowed: true, speech_alive: false, note: null },
    avail: null,
    turns: [],
    holding: false,
    waitingForStop: false,
    rec: null,          // { stream, ctx, src, proc, chunks, rate, startedAt, listenId }
    busy: false,
    status: '',
    error: '',
    typed: '',
    pending: null,     // Kelly's words while JARVIS is thinking about them
    lastCount: -1,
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
          ? '<span class="workSent">Opened in Claude Code: press Send there</span>'
          : `<button class="btn subtle workResolve" data-talk="resolve" data-item="${esc(it.id)}">Resolve</button>`;
      return `<li><span class="workText">${label}</span>${action}</li>`;
    };
    const list = (w.items && w.items.length ? w.items : w.now.map((text) => ({ id: null, text })));
    const now = list.length ? `<ul class="workList">${list.map(item).join('')}</ul>` : '<div class="muted">Nothing in progress.</div>';
    const dec = w.decisions.length
      ? `<details class="talkBriefMore" data-keep="decisions"><summary>Your decisions not yet recorded (${w.decisions.length})</summary><ul class="workList">${w.decisions.map((x) => `<li>${esc(x.replace(/\s*NOT YET RECORDED\.?\s*$/i, ''))}</li>`).join('')}</ul></details>`
      : '';
    return `<details class="talkWork" ${T.workOpen ? 'open' : ''}><summary><b>Work in progress</b> <span class="muted">· ${w.now.length} item${w.now.length === 1 ? '' : 's'} · shared with JARVIS in Claude Code</span></summary>${now}${dec}</details>`;
  }

  // One reply is one plain answer (2026-12-06). Choices show only when JARVIS
  // offers a real one; a brief card shows once, on the latest reply that has it.
  function replyHtml(t, showBrief = true) {
    const r = t.reply;
    const answer = esc(r.answer).split(/\n{2,}/).map((p) => `<p>${p}</p>`).join('');
    const opts = r.options.length
      ? `<div class="talkOptions">${r.options.map((o, i) => `<button class="btn ${i === 0 ? 'primary' : ''}" data-talk="choose" data-label="${esc(o.label)}" title="${esc(o.detail)}" ${T.busy ? 'disabled' : ''}>${esc(o.label)}</button>`).join('')}</div>`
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
          <div class="rowMeta">${t.opened ? '<b>Opened in Claude Code.</b> Read it there and press Send when you are ready.' : 'Nothing runs until you press Send in Claude Code.'}</div>
        </div>`
      : '';
    return `<div class="talkAnswer">${answer}</div>${decision}${opts}${brief}`;
  }

  function turnHtml(t, showBrief = true) {
    if (t.who === 'kelly') return `<div class="turn kelly"><div class="turnText">${esc(t.text)}</div>${t.heard ? '<div class="turnWho">heard by voice</div>' : ''}</div>`;
    if (t.reply) return `<div class="turn jarvis"><div class="turnWho">JARVIS</div><div class="turnText">${replyHtml(t, showBrief)}</div></div>`;
    return `<div class="turn jarvis"><div class="turnWho">JARVIS</div><div class="turnText">${esc(t.text)}</div></div>`;
  }

  function threadHtml() {
    const lastFor = new Map();
    T.turns.forEach((t, i) => { if (t.brief_id) lastFor.set(t.brief_id, i); });
    const parts = T.turns.map((t, i) => turnHtml(t, !t.brief_id || lastFor.get(t.brief_id) === i));
    if (T.pending) parts.push(turnHtml({ who: 'kelly', text: T.pending.text, heard: T.pending.heard }));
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

  function render() {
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
    const listening = Boolean(T.rec);
    const canPress = !T.busy || listening;
    const speaking = T.gate.state === 'speaking' || T.gate.speech_alive;
    const count = T.turns.length + (T.pending ? 1 : 0);
    el.innerHTML = `<section class="talkPanel talkSimple">
      ${workHtml()}
      <div class="workTurns">${threadHtml()}</div>
      ${T.error ? `<div class="callout bad">${esc(T.error)}</div>` : ''}
      ${T.gate.note ? `<div class="callout slate">${esc(T.gate.note)}</div>` : ''}
      ${problemsHtml()}
      ${listening ? '<div class="talkListening"><span class="micLight on" aria-hidden="true"></span>Listening… let go when you are done.</div>' : ''}
      <div class="talkComposer">
        <textarea id="talkTyped" rows="2" maxlength="2000" placeholder="Talk to JARVIS…" aria-label="Message to JARVIS">${esc(T.typed)}</textarea>
        <button class="talkMic ${listening ? 'on' : ''}" data-talk="hold" ${canPress ? '' : 'disabled'} aria-pressed="${listening}" title="Hold to talk">${listening ? 'Listening' : 'Hold to talk'}</button>
        ${speaking || T.busy ? '<button class="btn talkStop" data-talk="stop">Stop</button>' : `<button class="btn primary" data-talk="send" ${T.busy ? 'disabled' : ''}>Send</button>`}
      </div>
      <div class="talkFoot"><span class="muted">Enter sends · Shift+Enter for a new line · This conversation is kept on this Mac.</span><button class="btn subtle" data-talk="forget">Start over</button></div>
    </section>`;
    for (const d of el.querySelectorAll('details[data-keep]')) if (openKeys.has(d.dataset.keep)) d.open = true;
    const again = findByKey(el, activeKey);
    if (again && !again.disabled) {
      again.focus({ preventScroll: true });
      if (hadFocus) { try { again.setSelectionRange(selStart, selEnd); } catch { /* ignore */ } }
    }
    if (count !== T.lastCount) {
      T.lastCount = count;
      const c = el.querySelector('.talkComposer');
      if (c) c.scrollIntoView({ block: 'end' });
    }
  }

  async function loadConversation() {
    try {
      const c = await api.talk('conversation');
      if (c && Array.isArray(c.turns)) T.turns = c.turns;
    } catch { /* keep what is shown */ }
  }

  function applyWork(w) {
    if (!w || !Array.isArray(w.now) || !Array.isArray(w.decisions)) return;
    const items = Array.isArray(w.items)
      ? w.items.filter((it) => it && typeof it.id === 'string' && typeof it.text === 'string').map((it) => ({ id: it.id, text: it.text, resolvable: it.resolvable === true }))
      : [];
    const st = w.status && typeof w.status === 'object' ? w.status : {};
    const ok = (v) => (['ok', 'missing', 'unreadable'].includes(v) ? v : 'unreadable');
    T.work = { now: w.now.map(String), decisions: w.decisions.map(String), items, status: { now: ok(st.now), decisions: ok(st.decisions) } };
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
    T.error = ''; T.busy = true; render();
    try {
      const r = await api.talk('ask', { text: words, heard: Boolean(heard) });
      if (r && r.ok === false && !r.code) T.error = r.reason || 'JARVIS could not answer.';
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
    if (!T.holding) { await api.talk('listen-cancel'); return; }
    let stream;
    try {
      stream = await navigator.mediaDevices.getUserMedia({ audio: { channelCount: 1, echoCancellation: true, noiseSuppression: true, autoGainControl: true } });
    } catch {
      await api.talk('listen-cancel');
      T.error = 'JARVIS could not open the microphone. Check System Settings → Privacy & Security → Microphone.'; render();
      return;
    }
    if (!T.holding) { stream.getTracks().forEach((t) => t.stop()); await api.talk('listen-cancel'); return; }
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
    if (!T.holding) { releaseMic(rec); await api.talk('listen-cancel'); return; }
    T.rec = rec; T.error = ''; render();
  }

  async function finishListening() {
    const rec = T.rec; if (!rec) return;
    T.rec = null;
    releaseMic(rec);
    if (Date.now() - rec.startedAt < 350) {
      await api.talk('listen-cancel');
      T.error = 'Hold the button down while you speak, then let go.'; render();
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

  async function press() {
    if (T.holding) return;
    T.holding = true; T.error = '';
    await startListening();
  }

  async function release() {
    if (!T.holding) return;
    T.holding = false; T.waitingForStop = false;
    if (T.rec) await finishListening(); else render();
  }

  async function stopAll() {
    T.waitingForStop = false;
    if (T.rec) { const rec = T.rec; T.rec = null; releaseMic(rec); }
    try { await api.talk('stop'); } catch {}
    render();
  }

  // ---- events ----------------------------------------------------------------
  document.addEventListener('pointerdown', (e) => {
    const b = e.target.closest('[data-talk="hold"]');
    if (!b || b.disabled) return;
    e.preventDefault();
    press();
  });
  document.addEventListener('pointerup', () => { release(); });
  document.addEventListener('pointercancel', () => { release(); });
  window.addEventListener('blur', () => { release(); });

  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') { stopAll(); return; }
    if ((e.key === ' ' || e.key === 'Enter') && e.target?.dataset?.talk === 'hold' && !e.repeat) { e.preventDefault(); press(); }
  });
  document.addEventListener('keyup', (e) => {
    if ((e.key === ' ' || e.key === 'Enter') && e.target?.dataset?.talk === 'hold') { e.preventDefault(); release(); }
  });

  document.addEventListener('click', async (e) => {
    const b = e.target.closest('[data-talk]'); if (!b) return;
    const act = b.dataset.talk;
    if (act === 'stop') { await stopAll(); return; }
    if (act === 'send') {
      const ta = document.getElementById('talkTyped');
      const text = ta ? ta.value : T.typed;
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
    if (act === 'choose') { await ask(`I choose: ${b.dataset.label}`, false); return; }
    if (act === 'forget') {
      if (!window.confirm('Start over? This clears the conversation on this Mac.')) return;
      T.turns = []; T.error = ''; try { await api.talk('forget'); } catch {} render(); return;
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
  document.addEventListener('input', (e) => { if (e.target?.id === 'talkTyped') T.typed = String(e.target.value || ''); });
  // Enter sends; Shift+Enter makes a new line.
  document.addEventListener('keydown', (e) => {
    if (e.target?.id !== 'talkTyped' || e.key !== 'Enter' || e.shiftKey || e.isComposing) return;
    e.preventDefault();
    const text = e.target.value;
    if (!String(text).trim() || T.busy) return;
    T.typed = ''; ask(text, false);
  });

  api.onTalkState(async (s) => {
    if (s && s.work) applyWork(s.work);   // a live work-list update from MAIN
    T.gate = s || T.gate;
    if (T.waitingForStop && s?.listen_allowed) {
      T.waitingForStop = false;
      if (T.holding && !T.rec) { await startListening(); return; }
    }
    render();
  });

  window.JarvisTalk = {
    mount() {
      render();
      if (!T.avail) refreshAvailability();
      if (!T.loaded) { T.loaded = true; Promise.all([loadConversation(), loadWork()]).then(render); }
      else loadWork().then(render);
    },
  };
  // Work finished in Claude Code shows up when Kelly comes back to the window.
  window.addEventListener('focus', () => { if (document.getElementById('talkPanel')) loadWork().then(render); });
  document.addEventListener('toggle', (e) => { if (e.target?.classList?.contains('talkWork')) T.workOpen = e.target.open; }, true);
  api.talk('state').then((s) => { if (s) T.gate = s; render(); }).catch(() => {});
})();
