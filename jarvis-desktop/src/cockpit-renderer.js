'use strict';
// JARVIS cockpit: the default view (Stage 2, 2026-12-08). The composition and
// visual language are the founder-approved concept, frozen ("Keep the design.
// Make it real."). Every value comes from the shared work list through
// JarvisCockpitModel; what has no honest source is left out, never faked.
// The conversation is the same talk panel as Work, with the input pinned.
(function () {
  const M = window.JarvisCockpitModel;
  const esc = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const THEME_KEY = 'jarvis.cockpit.theme';
  const loadMode = () => { try { const v = localStorage.getItem(THEME_KEY); return ['auto', 'noir', 'dune'].includes(v) ? v : 'auto'; } catch { return 'auto'; } };
  const C = { mode: loadMode(), build: '', unsub: null, timer: null };

  function timeText(iso) {
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return '';
    const hm = d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
    return d.toDateString() === new Date().toDateString() ? hm : `${d.toLocaleDateString([], { month: 'short', day: 'numeric' })} ${hm}`;
  }
  // The first clause of a long summary; the rest is one click away.
  function firstClause(s, max = 170) {
    const t = String(s || '').split(/;\s+/)[0].trim();
    return t.length > max ? `${t.slice(0, max - 1).trimEnd()}…` : t;
  }

  function needsHtml(m) {
    if (m.status !== 'ok') {
      return `<section class="ck-needs" aria-label="Needs you"><div class="ck-pulse"><span></span></div><div><h2>I can't see what needs you right now</h2><p>${esc(M.headline(m))}</p></div><span></span></section>`;
    }
    if (!m.needs.length) {
      return `<section class="ck-needs calm" aria-label="Needs you"><div class="ck-pulse"><span></span></div><div><h2>Nothing on the work list needs you</h2><p>This is read from the whole work list${m.updated ? `, updated ${esc(timeText(m.updated))}` : ''}.</p></div><span></span></section>`;
    }
    const n = m.needs.length;
    return `<section class="ck-needs" aria-label="Needs you">
      <div class="ck-pulse"><span></span></div>
      <div>
        <h2>${n === 1 ? 'One thing needs you' : `${n} things need you`}</h2>
        <p>Every item waiting on you, from the whole work list. Nothing is decided by clicking.</p>
        <ul class="ck-needList">${m.needs.map((x) => `<li${x.security ? ' class="sec"' : ''}>${x.security ? '<b>SECURITY</b> ' : ''}${esc(x.title)}</li>`).join('')}</ul>
      </div>
      <button class="ck-btn" data-cockpit="ask-needs">Talk it through →</button>
    </section>`;
  }

  function roomsHtml(m) {
    if (!m.rooms.length) return '<div class="ck-empty">No project has a dated standing on the work list yet.</div>';
    return `<div class="ck-rooms">${m.rooms.map((r, i) => `<article class="ck-room${i % 3 === 0 ? ' amber' : ''}">
        <div class="head"><div><h3>${esc(r.name)}</h3><div class="ck-state">As of ${esc(r.as_of)}${r.source ? ` · ${esc(r.source)}` : ''}</div></div></div>
        <div class="ck-next"><small>WHERE IT STANDS</small>${esc(firstClause(r.summary))}</div>
        <details class="ck-more"><summary>More</summary><p>${esc(r.summary)}</p></details>
      </article>`).join('')}</div>`;
  }

  function rowsHtml(rows, dot, emFor, cap) {
    if (!rows.length) return '';
    const row = (x) => `<div class="ck-row"><span class="ck-dot ${dot}"></span><span>${esc(x.title)}${x.result ? `<span class="ck-res">${esc(firstClause(x.result, 120))}</span>` : ''}</span><em>${esc(emFor(x))}</em></div>`;
    const head = rows.slice(0, cap).map(row).join('');
    const rest = rows.slice(cap);
    return head + (rest.length ? `<details class="ck-more"><summary>All ${rows.length}</summary>${rest.map(row).join('')}</details>` : '');
  }

  function html(m) {
    const r = M.rhythm(C.mode);
    const tel = [
      m.updated ? `WORK LIST UPDATED · ${esc(timeText(m.updated))}` : 'WORK LIST · NOT YET READ',
      C.build ? `BUILD ${esc(C.build)}` : '',
    ].filter(Boolean).join('<br>');
    return `<div class="cockpit${r.theme === 'dune' ? ' dune' : ''}${r.weekend ? ' quiet' : ''}" style="--warmth:${r.warmth}deg">
      <div class="ck-sky"></div><div class="ck-city"></div><div class="ck-rain"></div><div class="ck-scan"></div><div class="ck-grain"></div>
      <div class="ck-app">
        <main class="ck-main">
          <div class="ck-top">
            <div>
              <div class="ck-brand">J A R V I S &nbsp;·&nbsp; <b>SOULLAB</b></div>
              <h1>${esc(M.greeting())}, <em>Kelly.</em></h1>
              <p class="ck-sub">${esc(M.headline(m))}</p>
            </div>
            <div class="ck-telemetry">
              <div class="ck-themes" role="group" aria-label="Theme">${['auto', 'noir', 'dune'].map((t) => `<button data-cockpit-theme="${t}" aria-pressed="${C.mode === t}">${t.toUpperCase()}</button>`).join('')}</div>
              <div class="ck-rhythm">${esc(r.caption)}</div>
              ${tel}
              <div class="ck-nav"><button data-view="library">Akashic</button> · <button data-view="today">Older views</button></div>
            </div>
          </div>
          ${m.cut ? '<div class="ck-warn">The work list is longer than JARVIS Desktop reads. Items past that point are not shown.</div>' : ''}
          ${needsHtml(m)}
          <section><div class="ck-label">Projects · where we're going</div>${roomsHtml(m)}</section>
          <section class="ck-split">
            <div class="ck-list"><div class="ck-label">I'm taking care of</div>${rowsHtml(m.care, '', (x) => x.state.toUpperCase(), 6) || '<div class="ck-empty">Nothing is moving on the work list.</div>'}</div>
            <div class="ck-list"><div class="ck-label">Accomplished · on the work list</div>${rowsHtml(m.done, 'g', (x) => x.state.toUpperCase(), 5) || '<div class="ck-empty">Nothing is marked done yet.</div>'}</div>
          </section>
        </main>
        <aside class="ck-talk" aria-label="Conversation">
          <header><div class="ck-orb"></div><b>JARVIS</b></header>
          <div id="talkPanel"></div>
        </aside>
      </div>
    </div>`;
  }

  function draw() {
    const root = document.getElementById('cockpitRoot');
    if (!root || !M) return;
    const work = window.JarvisTalk ? window.JarvisTalk.work() : null;
    const m = M.build(work);
    // Keep the conversation's own DOM: only the left side and frame redraw.
    const talk = root.querySelector('#talkPanel');
    root.innerHTML = html(m);
    if (talk) root.querySelector('#talkPanel').replaceWith(talk);
  }

  window.JarvisCockpit = {
    mount(opts = {}) {
      C.build = String(opts.build || '').slice(0, 9);
      draw();
      if (window.JarvisTalk) {
        if (!C.unsub) C.unsub = window.JarvisTalk.onWork(() => draw());
        window.JarvisTalk.mount();
      }
      // The rhythm follows the clock; redraw on the hour boundary, cheaply.
      if (!C.timer) C.timer = setInterval(() => { if (document.getElementById('cockpitRoot')) draw(); }, 5 * 60 * 1000);
    },
    model() { return M.build(window.JarvisTalk ? window.JarvisTalk.work() : null); },
  };

  document.addEventListener('click', (e) => {
    const t = e.target.closest('[data-cockpit-theme]');
    if (t) {
      C.mode = t.dataset.cockpitTheme;
      try { localStorage.setItem(THEME_KEY, C.mode); } catch { /* the choice lasts this session */ }
      draw();
      return;
    }
    const a = e.target.closest('[data-cockpit]');
    if (a && a.dataset.cockpit === 'ask-needs' && window.JarvisTalk) {
      // Words in the message box for Kelly to send, or not. Nothing is sent.
      window.JarvisTalk.prefill('What needs me, and what do you recommend for each?');
    }
  });
})();
