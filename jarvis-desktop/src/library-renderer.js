/* JARVIS Library (renderer side). Founder request 2026-12-07.
 *
 * Every brief JARVIS has drafted, to browse and reread: its date, where it
 * stands on the shared work list, and what came back. READ ONLY. This file asks
 * MAIN for the list ('library') and draws it. It has no button that opens,
 * sends, resends or starts a brief, and no Resolve; the only controls are a
 * search box, two filters and choosing a brief to read.
 *
 * Everything drawn is built with createElement and textContent, never as HTML,
 * so nothing in a brief (a title with markup in it, say) can be anything but text.
 */
'use strict';

(function () {
  const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  // The states used on the work list, in the order the work moves through them.
  const STATES = ['ready', 'needs you', 'running', 'in review', 'merged', 'live', 'accepted', 'done'];
  const RANGES = [['all', 'Any date'], ['7', 'Last 7 days'], ['30', 'Last 30 days']];
  const DAY = 24 * 60 * 60 * 1000;
  const UNLISTED = 'Not on the work list yet';

  const cap = (s) => (s ? s.charAt(0).toUpperCase() + s.slice(1) : s);

  // "7 Dec 2026", in this Mac's own time.
  function formatDate(iso) {
    const ms = Date.parse(iso || '');
    if (!Number.isFinite(ms)) return 'Date not known';
    const d = new Date(ms);
    return `${d.getDate()} ${MONTHS[d.getMonth()]} ${d.getFullYear()}`;
  }

  function searchText(e) {
    const b = e.brief || {};
    return [e.title, b.objective, b.scope, ...(Array.isArray(b.exclusions) ? b.exclusions : []), b.done_when, b.worker]
      .filter(Boolean).join('\n').toLowerCase();
  }

  // Every word typed must appear somewhere in the title or the brief.
  function filterEntries(entries, f, nowMs) {
    const words = String((f && f.query) || '').toLowerCase().split(/\s+/).filter(Boolean);
    const days = f && /^\d+$/.test(String(f.range)) ? Number(f.range) : 0;
    const status = (f && f.status) || 'all';
    return (Array.isArray(entries) ? entries : []).filter((e) => {
      if (status !== 'all' && (e.status && e.status.state) !== status) return false;
      if (days) {
        const ms = Date.parse(e.created_at || '');
        if (!Number.isFinite(ms) || ms < nowMs - days * DAY) return false;
      }
      if (words.length) {
        const hay = searchText(e);
        if (!words.every((w) => hay.includes(w))) return false;
      }
      return true;
    });
  }

  // All the states, then the two that are not states, then any other word the
  // work list uses that is present in these briefs.
  function statusOptions(entries) {
    const opts = [['all', 'Any status'], ...STATES.map((s) => [s, cap(s)]), ['unlisted', UNLISTED]];
    const known = new Set(['all', 'unlisted', 'unreadable', 'listed', ...STATES]);
    const extra = [...new Set((entries || []).map((e) => e.status && e.status.state).filter((s) => s && !known.has(s)))].sort();
    if ((entries || []).some((e) => e.status && e.status.state === 'listed')) opts.push(['listed', 'On the work list (no state)']);
    for (const s of extra) opts.push([s, cap(s)]);
    return opts;
  }

  const statusWord = (e) => (e.status && e.status.state === 'unlisted' ? UNLISTED
    : e.status && e.status.state === 'unreadable' ? 'Work list can\'t be read'
      : cap((e.status && e.status.label) || ''));

  const api = typeof window !== 'undefined' ? window.jarvis : null;
  const L = { entries: [], loaded: false, error: false, workList: 'ok', cut: false, saved: true, setAside: false, query: '', status: 'all', range: 'all', selected: null };

  // h('div', { class: 'x' }, 'text', childNode): attributes are set as
  // attributes, strings become text nodes. There is no HTML parsing anywhere.
  function h(tag, attrs, ...kids) {
    const el = document.createElement(tag);
    for (const [k, v] of Object.entries(attrs || {})) {
      if (v === false || v == null) continue;
      if (k === 'class') el.className = String(v);
      else el.setAttribute(k, v === true ? '' : String(v));
    }
    for (const k of kids.flat()) {
      if (k == null || k === false) continue;
      el.appendChild(typeof k === 'string' ? document.createTextNode(k) : k);
    }
    return el;
  }
  const stateClass = (state) => String(state || '').replace(/[^a-z]+/g, '-');
  const callout = (text) => h('div', { class: 'callout bad' }, text);
  const muted = (text) => h('div', { class: 'muted' }, text);
  const empty = (text) => h('div', { class: 'empty' }, text);

  function itemEl(e) {
    const on = e.id === L.selected;
    return h('li', null, h('button', { type: 'button', class: `libItem${on ? ' on' : ''}`, 'data-lib-entry': e.id, 'aria-pressed': String(on) },
      h('span', { class: 'libTitle' }, e.title),
      h('span', { class: 'libMeta' },
        h('span', { class: 'libDate' }, formatDate(e.created_at)),
        h('span', { class: `libState ${stateClass(e.status && e.status.state)}` }, statusWord(e)))));
  }

  function detailEl(e) {
    if (!e) return empty('Choose a brief on the left to read it.');
    const st = e.status || {};
    let came;
    if (st.state === 'unlisted') came = [h('p', { class: 'muted' }, 'Nothing has come back. This brief is not on the work list yet.')];
    else if (st.state === 'unreadable') came = [h('p', { class: 'muted' }, 'I can\'t read the work list right now, so I can\'t say where this stands.')];
    else if (st.result) came = [h('p', null, st.result)];
    else came = [h('p', { class: 'muted' }, 'Nothing has come back yet.'), st.line ? h('p', { class: 'muted' }, `On the work list as: ${st.line}`) : null];
    const when = e.created_at ? formatDate(e.created_at) : 'Date not known';
    return h('article', { class: 'libDetail', 'aria-label': e.title },
      h('h2', null, e.title),
      muted(`Drafted ${when}.${e.opened ? ' You opened it in Claude Code.' : ''}`),
      h('h3', null, 'Where it stands'),
      h('p', null, h('span', { class: `libState ${stateClass(st.state)}` }, statusWord(e))),
      h('h3', null, 'What came back'),
      came,
      h('h3', null, 'The brief'),
      h('pre', { class: 'libBrief' }, e.markdown),
      muted('This is a record. Reading it here does not send or start anything.'));
  }

  function resultsEl() {
    const root = h('div', null);
    if (!L.loaded) { root.appendChild(muted('Reading Soullab\'s Akashic…')); return root; }
    if (L.error) { root.appendChild(callout('Soullab\'s Akashic could not be read just now.')); return root; }
    if (!L.entries.length) { root.appendChild(empty('No briefs yet.')); return root; }
    const shown = filterEntries(L.entries, L, Date.now());
    const sel = L.entries.find((e) => e.id === L.selected) || null;
    if (L.workList === 'unreadable') root.appendChild(callout('I can\'t read the shared work list right now, so where each brief stands is not shown. This is not the same as nothing happening.'));
    if (L.setAside) root.appendChild(muted('An earlier file for Soullab\'s Akashic couldn\'t be read, so it was kept aside on this Mac and a fresh one started.'));
    if (!L.saved) root.appendChild(callout('Soullab\'s Akashic could not be saved on this Mac, so a new brief may be missing from it after JARVIS closes.'));
    if (L.cut && L.entries.some((e) => e.status && e.status.state === 'unlisted')) root.appendChild(muted('The work list is longer than JARVIS Desktop reads, so a brief shown as not on it may be further down.'));
    root.appendChild(h('div', { class: 'libGrid' },
      h('div', null,
        h('div', { class: 'muted libCount' }, `${shown.length} of ${L.entries.length} brief${L.entries.length === 1 ? '' : 's'}`),
        shown.length ? h('ul', { class: 'libList' }, shown.map(itemEl)) : empty('No briefs match.')),
      h('div', null, detailEl(sel))));
    return root;
  }

  function redrawResults() {
    const el = document.getElementById('libResults');
    if (!el) return;
    const keep = el.querySelector('.libList');
    const top = keep ? keep.scrollTop : 0;
    el.replaceChildren(resultsEl());
    const list = el.querySelector('.libList');
    if (list) list.scrollTop = top;
  }

  const optionEls = (list, cur) => list.map(([v, t]) => { const o = h('option', { value: v }, t); if (v === cur) o.selected = true; return o; });

  function drawShell() {
    const el = document.getElementById('libraryPanel');
    if (!el) return;
    const search = h('input', { type: 'search', id: 'libSearch', placeholder: 'Search titles and briefs', 'aria-label': 'Search titles and briefs', autocomplete: 'off' });
    search.value = L.query;
    el.replaceChildren(h('section', { class: 'libraryPanel' },
      h('div', { class: 'eyebrow' }, 'Soullab\'s Akashic'),
      h('h1', { class: 'libHead' }, 'Every brief JARVIS has drafted'),
      h('div', { class: 'muted libKept' }, 'Kept only on this Mac. Start over doesn\'t remove briefs, and there\'s no delete button yet.'),
      h('div', { class: 'libControls' }, search,
        h('select', { id: 'libStatus', 'aria-label': 'Show briefs by status' }, optionEls(statusOptions(L.entries), L.status)),
        h('select', { id: 'libRange', 'aria-label': 'Show briefs by date' }, optionEls(RANGES, L.range))),
      h('div', { id: 'libResults' })));
    redrawResults();
  }

  async function load() {
    try {
      const r = await api.talk('library');
      if (!r || r.ok !== true || !Array.isArray(r.entries)) throw new Error('bad');
      L.entries = r.entries; L.workList = r.work_list || 'ok'; L.cut = r.list_may_be_cut === true; L.saved = r.saved !== false; L.setAside = typeof r.set_aside_at === 'string'; L.error = false;
      if (L.selected && !L.entries.some((e) => e.id === L.selected)) L.selected = null;
    } catch { L.error = true; }
    L.loaded = true;
    if (!document.getElementById('libraryPanel')) return;
    if (!statusOptions(L.entries).some(([v]) => v === L.status)) L.status = 'all';
    // Never redraw the search box while Kelly is typing in it.
    if (document.activeElement && document.activeElement.id === 'libSearch') {
      const sel = document.getElementById('libStatus');
      if (sel) sel.replaceChildren(...optionEls(statusOptions(L.entries), L.status));
      redrawResults();
    } else drawShell();
  }

  if (typeof document !== 'undefined' && api) {
    document.addEventListener('click', (e) => {
      const b = e.target && e.target.closest ? e.target.closest('[data-lib-entry]') : null;
      if (!b || !document.getElementById('libraryPanel')) return;
      L.selected = b.dataset.libEntry;
      redrawResults();
    });
    document.addEventListener('input', (e) => {
      if (e.target && e.target.id === 'libSearch') { L.query = String(e.target.value || ''); redrawResults(); }
    });
    document.addEventListener('change', (e) => {
      if (!e.target) return;
      if (e.target.id === 'libStatus') { L.status = String(e.target.value || 'all'); redrawResults(); }
      if (e.target.id === 'libRange') { L.range = String(e.target.value || 'all'); redrawResults(); }
    });
    // Where each brief stands changes when work moves in Claude Code.
    if (typeof api.onTalkState === 'function') {
      api.onTalkState((s) => { if (s && s.work && document.getElementById('libraryPanel')) load(); });
    }
    window.addEventListener('focus', () => { if (document.getElementById('libraryPanel')) load(); });
    window.JarvisLibrary = {
      mount() { drawShell(); load(); },
    };
  }

  if (typeof module !== 'undefined' && module.exports) module.exports = { formatDate, filterEntries, statusOptions, searchText };
})();
