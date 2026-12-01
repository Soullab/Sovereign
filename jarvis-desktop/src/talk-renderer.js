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
  };

  const esc = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

  function plainState() {
    if (T.rec) return 'Listening… let go when you are done.';
    if (T.waitingForStop) return 'Stopping George… keep holding and I will listen as soon as he is quiet.';
    switch (T.gate.state) {
      case 'transcribing': return 'Writing down what you said…';
      case 'thinking': return 'Thinking it over with Claude…';
      case 'speaking': return 'George is speaking. Press Stop (or Esc) to cut him off.';
      case 'stopping': return 'Stopping…';
      case 'stop_unconfirmed': return 'I could not confirm George stopped, so the microphone stays off. Close and reopen JARVIS if this lasts.';
      default: return 'Ready. Hold the button and talk.';
    }
  }

  function availLine() {
    const a = T.avail;
    if (!a) return '';
    const bits = [];
    bits.push(a.ears?.ready ? 'Hearing: on this Mac' : `Hearing: ${a.ears?.reason || 'not ready'}`);
    bits.push(a.mind?.ready ? 'Thinking: Claude' : `Thinking: ${a.mind?.reason || 'not ready'}`);
    bits.push(a.voice?.ready ? 'Voice: George, on this Mac' : `Voice: ${a.voice?.reason || 'not ready'} Replies will be on screen only.`);
    return bits.map((b) => `<div>${esc(b)}</div>`).join('');
  }

  function replyHtml(t) {
    const r = t.reply;
    const opts = r.options.length
      ? `<div class="talkPart"><span class="talkLabel">Your options</span><div class="talkOptions">${r.options.map((o, i) => `<button class="btn ${i === 0 ? 'primary' : ''}" data-talk="choose" data-label="${esc(o.label)}">${esc(o.label)}${i === 0 ? ' (recommended)' : ''}</button><div class="talkOptDetail">${esc(o.detail)}</div>`).join('')}</div></div>`
      : '';
    const brief = r.brief && t.brief_id
      ? `<div class="talkBrief"><b>Brief ready: ${esc(r.brief.title)}</b>
          <div><span class="talkLabel">Objective</span> ${esc(r.brief.objective)}</div>
          <div><span class="talkLabel">Scope</span> ${esc(r.brief.scope)}</div>
          <div><span class="talkLabel">Will not</span> ${esc(r.brief.exclusions.join(' · '))}</div>
          <div><span class="talkLabel">Done when</span> ${esc(r.brief.done_when)}</div>
          <div><span class="talkLabel">Who does it</span> ${esc(r.brief.tier)}${r.brief.worker ? ` — ${esc(r.brief.worker)}` : ''}</div>
          <div class="actions"><button class="btn primary" data-talk="open-brief" data-brief="${esc(t.brief_id)}">Open in Claude Code</button></div>
          <div class="rowMeta">Opening it puts the brief in a new Claude Code message box. Nothing runs until you press Send there. Saying “yes” out loud does not start anything.</div>
          ${t.opened ? '<div class="rowMeta"><b>Opened in Claude Code.</b> Read it there and press Send when you are ready.</div>' : ''}
        </div>`
      : '';
    return `<div class="talkPart"><span class="talkLabel">What is going on</span>${esc(r.going_on)}</div>
      <div class="talkPart"><span class="talkLabel">Where it fits</span>${esc(r.fits_in_build)}</div>
      <div class="talkPart"><span class="talkLabel">My suggestion</span>${esc(r.suggestion)}</div>
      ${opts}
      <div class="talkPart talkAsk">${esc(r.question)}</div>${brief}`;
  }

  function turnsHtml() {
    if (!T.turns.length) return '<div class="empty">Try: “What is the state of Writer\'s Studio?” or “I want the House page to feel calmer. Where are we with that?”</div>';
    return T.turns.map((t) => {
      if (t.who === 'kelly') return `<div class="turn kelly"><div class="turnWho">You${t.heard ? ' · what JARVIS heard' : ''}</div><div class="turnText">${esc(t.text)}</div></div>`;
      if (t.reply) return `<div class="turn jarvis"><div class="turnWho">JARVIS</div><div class="turnText">${replyHtml(t)}</div></div>`;
      return `<div class="turn jarvis"><div class="turnWho">JARVIS</div><div class="turnText">${esc(t.text)}</div></div>`;
    }).join('');
  }

  function render() {
    const el = document.getElementById('talkPanel');
    if (!el) return;
    const listening = Boolean(T.rec);
    const canPress = !T.busy || listening;
    el.innerHTML = `<section class="section talkPanel">
      <h2>Talk with JARVIS</h2>
      <div class="talkControls">
        <button class="talkButton ${listening ? 'on' : ''}" data-talk="hold" ${canPress ? '' : 'disabled'} aria-pressed="${listening}">
          <span class="micLight ${listening ? 'on' : ''}" aria-hidden="true"></span>${listening ? 'Listening…' : 'Hold to talk'}
        </button>
        <button class="btn talkStop" data-talk="stop">Stop</button>
        <div class="talkStatus"><div><b>${esc(plainState())}</b></div><div class="muted">Hold the button while you speak, let go when you are done. The microphone is off unless the button is held.</div></div>
      </div>
      ${T.error ? `<div class="callout bad">${esc(T.error)}</div>` : ''}
      ${T.gate.note ? `<div class="callout slate">${esc(T.gate.note)}</div>` : ''}
      <div class="workTurns">${turnsHtml()}</div>
      <div class="workComposer"><label for="talkTyped"><b>Or type it</b></label><textarea id="talkTyped" rows="2" maxlength="2000" placeholder="Type here if you would rather not speak.">${esc(T.typed)}</textarea>
        <div class="actions"><button class="btn primary" data-talk="send" ${T.busy ? 'disabled' : ''}>Send to JARVIS</button><button class="btn subtle" data-talk="forget">Start over</button></div></div>
      <div class="rowMeta talkAvail">${availLine()}</div>
    </section>`;
  }

  async function refreshAvailability() {
    try { T.avail = await api.talk('availability'); } catch { T.avail = null; }
    render();
  }

  // ---- the one door for words (V-2) ----------------------------------------
  async function ask(text, heard) {
    const words = String(text || '').trim();
    if (!words) return;
    T.turns.push({ who: 'kelly', text: words, heard });
    T.error = ''; T.busy = true; render();
    try {
      const r = await api.talk('ask', { text: words });
      if (r?.stopped) T.turns.push({ who: 'jarvis', text: 'Stopped.' });
      else if (r?.ok) T.turns.push({ who: 'jarvis', reply: r.reply, brief_id: r.brief_id || null });
      else T.error = r?.reason || 'JARVIS could not answer.';
    } catch (e) {
      T.error = 'JARVIS could not answer.';
    } finally {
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
    if (act === 'choose') { await ask(`I choose: ${b.dataset.label}`, false); return; }
    if (act === 'forget') { T.turns = []; T.error = ''; try { await api.talk('forget'); } catch {} render(); return; }
    if (act === 'open-brief') {
      // A click is the only approval (V-1/V-2). Kelly still presses Send in Claude Code.
      const r = await api.talk('open-brief', { brief_id: b.dataset.brief });
      const turn = T.turns.find((t) => t.brief_id === b.dataset.brief);
      if (r?.ok && turn) turn.opened = true; else if (!r?.ok) T.error = r?.reason || 'Could not open Claude Code.';
      render();
    }
  });
  document.addEventListener('input', (e) => { if (e.target?.id === 'talkTyped') T.typed = String(e.target.value || ''); });

  api.onTalkState(async (s) => {
    T.gate = s || T.gate;
    if (T.waitingForStop && s?.listen_allowed) {
      T.waitingForStop = false;
      if (T.holding && !T.rec) { await startListening(); return; }
    }
    render();
  });

  window.JarvisTalk = {
    mount() { render(); if (!T.avail) refreshAvailability(); },
  };
  api.talk('state').then((s) => { if (s) T.gate = s; render(); }).catch(() => {});
})();
