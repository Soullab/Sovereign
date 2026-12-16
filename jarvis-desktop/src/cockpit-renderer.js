'use strict';
// JARVIS cockpit: the default view. Show-ready build (2026-12-09): the
// founder-approved two-panel composition, finished in the Soullab family
// language, with Presentation mode, a quiet System panel, the voice's real
// state, a resizable conversation and project rooms. Every value comes from
// the shared work list and decisions record through JarvisCockpitModel; what
// has no honest source says "not yet" and is never filled in.
(function () {
  const M = window.JarvisCockpitModel;
  const esc = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const store = (k, v) => { try { if (v === undefined) return localStorage.getItem(k); localStorage.setItem(k, v); } catch { /* lasts this session */ } return null; };
  const session = (k, v) => { try { if (v === undefined) return sessionStorage.getItem(k); sessionStorage.setItem(k, v); } catch { /* lasts this view */ } return null; };
  const THEMES = [['auto', 'Auto'], ['dusk', 'Dune'], ['noir', 'Clarity'], ['dune', 'Presence']];
  const C = {
    mode: ['auto', 'dusk', 'noir', 'dune'].includes(store('jarvis.cockpit.theme')) ? store('jarvis.cockpit.theme') : 'auto',
    // Presentation is off whenever JARVIS opens; Kelly turns it on to show.
    presenting: session('jarvis.cockpit.presenting') === '1',
    room: session('jarvis.cockpit.room') || null,
    talkW: Math.min(760, Math.max(340, Number(store('jarvis.cockpit.talkw')) || 440)),
    expanded: false,
    system: false,
    build: '', unsub: null, unvoice: null, timer: null,
  };

  function timeText(iso) {
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return '';
    const hm = d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
    return d.toDateString() === new Date().toDateString() ? `today ${hm}` : `${d.toLocaleDateString([], { month: 'short', day: 'numeric' })} ${hm}`;
  }
  function firstClause(s, max = 180) {
    const t = String(s || '').split(/;\s+/)[0].trim();
    return t.length > max ? `${t.slice(0, max - 1).trimEnd()}…` : t;
  }
  const work = () => (window.JarvisTalk ? window.JarvisTalk.work() : null);
  const ICON_EXPAND = '<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round"><path d="M10 2h4v4M6 14H2v-4M14 2 9 7M2 14l5-5"/></svg>';
  const ICON_COLLAPSE = '<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round"><path d="M13 7H9V3M3 9h4v4M9 7l5-5M7 9l-5 5"/></svg>';

  // Old information is never shown as current (Kelly's walk, 12-09: "updated
  // Dec 8" read as today). Past 12 hours the age is said plainly.
  function staleNote(m) {
    if (m.status !== 'ok' || !m.updated) return '';
    const age = Date.now() - new Date(m.updated).getTime();
    if (!(age > 12 * 3600 * 1000)) return '';
    return `<p class="ck-stale">The work list was last updated ${esc(timeText(m.updated))}. Anything since then is not here yet.</p>`;
  }

  function needsHtml(m) {
    if (m.presentation) return '';
    if (m.status !== 'ok') {
      return `<section class="ck-card ck-needs" aria-label="Needs you"><div><h2><span class="mark"></span>I can't see what needs you right now</h2><p>${esc(M.headline(m))}</p></div></section>`;
    }
    if (!m.needs.length) {
      return `<section class="ck-card ck-needs calm" aria-label="Needs you"><div><h2><span class="mark"></span>Nothing on the work list needs you</h2><p>Read from the whole work list${m.updated ? `, updated ${esc(timeText(m.updated))}` : ''}.</p></div></section>`;
    }
    const n = m.needs.length;
    return `<section class="ck-card ck-needs" aria-label="Needs you">
      <div>
        <h2><span class="mark"></span>${n === 1 ? 'One thing needs you' : `${n} things need you`}</h2>
        <p>Every item waiting on you, from the whole work list. Nothing is decided by clicking.</p>
        <ul class="ck-needList">${m.needs.map((x) => `<li><button data-cockpit-ask="${esc(x.title)}">${x.security ? '<b>SECURITY</b>' : ''}${esc(x.title)}</button></li>`).join('')}</ul>
      </div>
      <button class="ck-btn" data-cockpit="ask-needs">Talk it through</button>
    </section>`;
  }

  function roomsHtml(m) {
    if (!m.rooms.length) return '<div class="ck-empty">No project has a dated standing on the work list yet.</div>';
    return `<div class="ck-rooms">${m.rooms.map((r) => `<button class="ck-card ck-room" data-cockpit-room="${esc(r.name)}">
        <h3>${esc(r.name)}</h3>
        <div class="ck-state">As of ${esc(r.as_of)}${r.source ? ` · ${esc(r.source)}` : ''}</div>
        <div class="ck-next">${r.withheld ? 'Details are kept off screen while presenting.' : esc(firstClause(r.summary))}</div>
        <span class="ck-enter">Enter the room →</span>
      </button>`).join('')}</div>`;
  }

  function rowsHtml(rows, dot, cap) {
    if (!rows.length) return '';
    const row = (x) => `<button class="ck-row" data-cockpit-ask="${esc(x.title)}"><span class="ck-dot ${dot}"></span><span>${esc(x.title)}${x.result ? `<span class="ck-res">${esc(firstClause(x.result, 130))}</span>` : ''}</span><em>${esc(x.state.toUpperCase())}</em></button>`;
    const rest = rows.slice(cap);
    return rows.slice(0, cap).map(row).join('') + (rest.length ? `<details class="ck-more"><summary>All ${rows.length}</summary>${rest.map(row).join('')}</details>` : '');
  }

  function homeHtml(m) {
    const care = m.presentation ? '' : `<div class="ck-card ck-list"><div class="ck-label">I'm taking care of</div>${rowsHtml(m.care, '', 6) || '<div class="ck-empty">Nothing is moving on the work list.</div>'}</div>`;
    return `${needsHtml(m)}
      <section><div class="ck-label">Projects · where we're going</div>${roomsHtml(m)}</section>
      <section class="ck-split${m.presentation ? ' one' : ''}">
        ${care}
        <div class="ck-card ck-list"><div class="ck-label">Accomplished · on the work list</div>${rowsHtml(m.done, 'g', m.presentation ? 8 : 5) || '<div class="ck-empty">Nothing to show here yet.</div>'}</div>
      </section>`;
  }

  function tile(title, body) { return `<article class="ck-card ck-tile"><h3>${esc(title)}</h3>${body}</article>`; }
  const notYet = (what) => `<p class="ck-notyet">Not yet. ${esc(what)}</p>`;
  function listOf(items, fmt, cap = 5) {
    const rest = items.slice(cap);
    return `<ul>${items.slice(0, cap).map(fmt).join('')}</ul>${rest.length ? `<details class="ck-more"><summary>All ${items.length}</summary><ul>${rest.map(fmt).join('')}</ul></details>` : ''}`;
  }

  function roomHtml(r, presenting) {
    const kept = 'Kept off screen while presenting.';
    const decisionText = (d) => { const p = d.split(' · '); return p.length > 1 ? { when: p[0], what: p.slice(1).join(' · ') } : { when: '', what: d }; };
    return `<nav class="ck-crumb" aria-label="Where you are"><button data-cockpit-room="">Your world</button><span aria-hidden="true">/</span><span>${esc(r.name)}</span></nav>
      <div class="ck-hello" style="padding-top:var(--sl-space-3)">
        <h1>${esc(r.name)}</h1>
        <p class="ck-sub">${r.standing ? esc(firstClause(r.standing, 240)) : presenting ? kept : 'No standing yet.'}</p>
        <div class="ck-state" style="margin-top:var(--sl-space-3)">Standing as of ${esc(r.as_of)}${r.source ? ` · ${esc(r.source)}` : ''}</div>
      </div>
      <section class="ck-tiles">
        ${tile('Vision', notYet('No vision statement is kept on this Mac for this project.'))}
        ${tile('Roadmap', notYet('No roadmap is kept on this Mac for this project.'))}
        ${tile('Active work', r.active.length ? listOf(r.active, (x) => `<li>${esc(x.title)}<small>${esc(x.state)}</small></li>`) : `<p class="ck-notyet">${presenting ? kept : 'Nothing on the work list is moving for this project.'}</p>`)}
        ${tile('Library', notYet('Briefs are not yet sorted by project.'))}
        ${tile('People', notYet('No team list is kept on this Mac for this project.'))}
        ${tile('Decisions', r.decisions.length ? listOf(r.decisions, (d) => { const x = decisionText(d); return `<li>${esc(firstClause(x.what, 150))}${x.when ? `<small>${esc(x.when)}</small>` : ''}</li>`; }, 4) : `<p class="ck-notyet">${presenting ? kept : 'No decision on record names this project.'}</p>`)}
      </section>
      ${r.standing && !presenting ? `<details class="ck-card ck-list ck-more"><summary>The whole standing</summary><p>${esc(r.standing)}</p></details>` : ''}
      ${r.done.length ? `<div class="ck-card ck-list"><div class="ck-label">Accomplished here</div>${rowsHtml(r.done, 'g', 4)}</div>` : ''}
      <div class="ck-card ck-milestone"><b>Next meaningful milestone</b><span class="ck-notyet">Not yet. No milestone is kept on this Mac for this project.</span></div>`;
  }

  function systemHtml(m, r) {
    if (!C.system) return '';
    return `<div class="ck-card ck-system" role="dialog" aria-label="System">
      <dl>
        <dt>JARVIS build</dt><dd>${esc(C.build || 'unknown')}</dd>
        <dt>Work list</dt><dd>${m.status === 'ok' ? `${m.total} items · updated ${esc(timeText(m.updated) || 'unknown')}` : esc(m.status)}</dd>
        <dt>Mood</dt><dd>${esc(r.caption)}</dd>
      </dl>
    </div>`;
  }

  function html() {
    const w = work();
    let m = M.build(w);
    if (C.presenting) m = M.present(m);
    const r = M.rhythm(C.mode);
    const inRoom = C.room ? M.room(w, C.room, C.presenting) : null;
    const left = inRoom ? roomHtml(inRoom, C.presenting) : `<div class="ck-hello">
        <h1>${esc(M.greeting())}, <em>Kelly.</em></h1>
        <p class="ck-sub">${esc(M.headline(m))}</p>
        ${staleNote(m)}
        ${C.presenting ? '<span class="ck-presenting">Presenting · private items are kept off screen</span>' : ''}
      </div>
      ${m.cut && !C.presenting ? '<div class="ck-warn">The work list is longer than JARVIS Desktop reads. Items past that point are not shown.</div>' : ''}
      ${homeHtml(m)}`;
    // Kept in place while presenting (hidden, inert) so no control moves.
    const held = C.presenting ? ' held" tabindex="-1" aria-hidden="true' : '';
    const nav = `<button class="ck-quiet${held}" ${C.presenting ? '' : 'data-view="library"'}>Akashic</button><button class="ck-quiet${held}" ${C.presenting ? '' : 'data-view="today"'}>Older views</button>`;
    return `<div class="cockpit${r.theme === 'noir' ? '' : ' ' + r.theme} part-${r.part}${r.weekend ? ' quiet' : ''}${C.expanded ? ' expanded' : ''}${C.presenting ? ' presenting' : ''}" style="--warmth:${r.warmth}deg;--talk-w:${C.talkW}px">
      <div class="ck-atm clarity"></div><div class="ck-atm presence"></div><div class="ck-atm dusk"></div><div class="ck-grain"></div>
      <div class="ck-app">
        <main class="ck-main">
          <div class="ck-barwrap"><div class="ck-bar">
            <div class="ck-brand">JARVIS · SOULLAB</div>
            <div class="ck-controls">
              <div class="ck-seg" role="group" aria-label="Mood">${THEMES.map(([t, label]) => `<button data-cockpit-theme="${t}" aria-pressed="${C.mode === t}">${label}</button>`).join('')}</div>
              <button class="ck-quiet" data-cockpit="present" aria-pressed="${C.presenting}"><span class="dot"></span>Presentation</button>
              ${nav}
              <button class="ck-quiet" data-cockpit="system" aria-pressed="${C.system}">System</button>
            </div>
          </div>${systemHtml(m, r)}</div>
          ${left}
        </main>
        <button class="ck-resize" data-cockpit="resize" aria-label="Resize the conversation (arrow keys)"></button>
        <aside class="ck-card ck-talk" aria-label="Conversation">
          <header><span class="ck-orb" aria-hidden="true"></span><b>JARVIS</b><span class="ck-voice" aria-live="polite"></span><span class="grow"></span>
            <button class="ck-quiet ck-newchat" data-talk="forget" title="Start over: clears this conversation on this Mac">New chat</button>
            <button class="ck-icon" data-cockpit="expand" aria-label="${C.expanded ? 'Back to two panels' : 'Conversation full screen'}">${C.expanded ? ICON_COLLAPSE : ICON_EXPAND}</button></header>
          <div id="talkPanel"></div>
        </aside>
      </div>
    </div>`;
  }

  function showVoice(v) {
    const orb = document.querySelector('#cockpitRoot .ck-orb');
    const words = document.querySelector('#cockpitRoot .ck-voice');
    if (orb) orb.className = `ck-orb ${v === 'idle' ? '' : v}`.trim();
    // Plain words beside the orb (tap to talk, 12-10): what JARVIS is doing now.
    if (words) words.textContent = ({ listening: 'Listening', thinking: 'Thinking', speaking: 'Speaking' })[v] || '';
  }

  function draw() {
    const root = document.getElementById('cockpitRoot');
    if (!root || !M) return;
    const talk = root.querySelector('#talkPanel');
    const scroll = root.querySelector('.ck-main')?.scrollTop || 0;
    // Moving the conversation out and back resets its scroll; keep Kelly's place.
    const thread = talk?.querySelector('.workTurns');
    const threadScroll = thread ? thread.scrollTop : 0;
    // Moving it also takes focus out of the message box; keep his typing
    // place: focus, caret and selection (Kelly, 2026-12-10).
    const typing = talk && talk.contains(document.activeElement) ? document.activeElement : null;
    const sel = typing && typeof typing.selectionStart === 'number' ? [typing.selectionStart, typing.selectionEnd, typing.selectionDirection] : null;
    const typingScroll = typing ? typing.scrollTop : 0;
    root.innerHTML = html();
    if (talk) root.querySelector('#talkPanel').replaceWith(talk);
    if (thread) thread.scrollTop = threadScroll;
    if (typing && typing.isConnected && document.activeElement !== typing) {
      typing.focus({ preventScroll: true });
      if (sel) { try { typing.setSelectionRange(sel[0], sel[1], sel[2] || 'none'); } catch { /* not a text box */ } }
      typing.scrollTop = typingScroll;
    }
    if (window.JarvisTalk && window.JarvisTalk.settle) window.JarvisTalk.settle();
    const main = root.querySelector('.ck-main');
    if (main) main.scrollTop = scroll;
    if (window.JarvisTalk) {
      if (window.JarvisTalk.setPresentation) window.JarvisTalk.setPresentation(C.presenting);
      if (window.JarvisTalk.voice) showVoice(window.JarvisTalk.voice());
    }
  }

  function setRoom(name) {
    C.room = name || null;
    session('jarvis.cockpit.room', C.room || '');
    draw();
    const main = document.querySelector('#cockpitRoot .ck-main');
    if (main) main.scrollTop = 0;
  }

  window.JarvisCockpit = {
    mount(opts = {}) {
      C.build = String(opts.build || '').slice(0, 9);
      draw();
      if (window.JarvisTalk) {
        if (!C.unsub) C.unsub = window.JarvisTalk.onWork(() => draw());
        if (!C.unvoice && window.JarvisTalk.onVoice) C.unvoice = window.JarvisTalk.onVoice(showVoice);
        window.JarvisTalk.mount();
      }
      if (!C.timer) C.timer = setInterval(() => { if (document.getElementById('cockpitRoot')) draw(); }, 5 * 60 * 1000);
    },
    model() { const m = M.build(work()); return C.presenting ? M.present(m) : m; },
    enterRoom(name) { setRoom(name); },
    presenting() { return C.presenting; },
  };

  document.addEventListener('click', (e) => {
    if (!e.target.closest('#cockpitRoot')) { if (C.system) { C.system = false; draw(); } return; }
    const t = e.target.closest('[data-cockpit-theme]');
    if (t) { C.mode = t.dataset.cockpitTheme; store('jarvis.cockpit.theme', C.mode); draw(); return; }
    const room = e.target.closest('[data-cockpit-room]');
    if (room) { setRoom(room.dataset.cockpitRoom); return; }
    // Any item on the left opens a conversation about it: the question goes
    // into the message box, ready to send. Nothing is sent or decided.
    const ask = e.target.closest('[data-cockpit-ask]');
    if (ask && window.JarvisTalk) { window.JarvisTalk.prefill(`Tell me about "${ask.dataset.cockpitAsk}": where it stands and what you recommend.`); return; }
    const a = e.target.closest('[data-cockpit]');
    if (!a) { if (C.system && !e.target.closest('.ck-system')) { C.system = false; draw(); } return; }
    const act = a.dataset.cockpit;
    if (act === 'ask-needs' && window.JarvisTalk) window.JarvisTalk.prefill('What needs me, and what do you recommend for each?');
    else if (act === 'present') { C.presenting = !C.presenting; session('jarvis.cockpit.presenting', C.presenting ? '1' : '0'); C.system = false; draw(); }
    else if (act === 'system') { C.system = !C.system; draw(); }
    else if (act === 'expand') { C.expanded = !C.expanded; draw(); }
  });

  // The conversation's width: drag its edge, or use the arrow keys on it.
  document.addEventListener('pointerdown', (e) => {
    const h = e.target.closest('[data-cockpit="resize"]');
    if (!h) return;
    e.preventDefault();
    const app = h.closest('.cockpit');
    const move = (ev) => {
      C.talkW = Math.min(760, Math.max(340, Math.round(window.innerWidth - ev.clientX - 24)));
      app.style.setProperty('--talk-w', `${C.talkW}px`);
    };
    const up = () => { document.removeEventListener('pointermove', move); document.removeEventListener('pointerup', up); store('jarvis.cockpit.talkw', String(C.talkW)); };
    document.addEventListener('pointermove', move);
    document.addEventListener('pointerup', up);
  });
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && C.system) { C.system = false; draw(); return; }
    const h = e.target.closest && e.target.closest('[data-cockpit="resize"]');
    if (!h || (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight')) return;
    e.preventDefault();
    C.talkW = Math.min(760, Math.max(340, C.talkW + (e.key === 'ArrowLeft' ? 40 : -40)));
    h.closest('.cockpit').style.setProperty('--talk-w', `${C.talkW}px`);
    store('jarvis.cockpit.talkw', String(C.talkW));
  });
})();
