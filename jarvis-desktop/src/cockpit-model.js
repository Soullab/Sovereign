'use strict';
// The cockpit's picture of Kelly's world (Stage 2 of the JARVIS Desktop UI/UX
// roadmap, 2026-12-08). Built ONLY from the shared work list that the Work
// view and JARVIS already read (shared-work.js), so the two can never
// disagree. Founder direction: "Keep the design. Make it real." Nothing here is
// invented: where the list has no honest source (progress percentages,
// milestone tracks, sessions watched), the model has no field for it.
//
// Loaded in the renderer as window.JarvisCockpitModel, and by tests via require.
(function (root) {
  const STATE_RE = /^\[([^\]]{1,30})\]\s*(.*)$/s;
  const STANDING_RE = /^(.{2,80}?) standing as of (\d{4}-\d{2}-\d{2}(?:[ T]\d{2}:\d{2}Z?)?)(?:,\s*from ([^—]+?))?\s*—\s*result:\s*(.*)$/s;

  function split(text) {
    const m = STATE_RE.exec(String(text || '').trim());
    return m ? { state: m[1].trim().toLowerCase(), rest: m[2].trim() } : { state: '', rest: String(text || '').trim() };
  }
  // The item's own headline: the words before its first " — " or " (".
  function title(rest, max = 140) {
    const cut = rest.search(/ — | \(|: result:/);
    const t = (cut > 12 ? rest.slice(0, cut) : rest).trim();
    return t.length > max ? `${t.slice(0, max - 1).trimEnd()}…` : t;
  }
  // What happened, from the item's own "result:" text, if it has one.
  function result(rest) {
    const i = rest.indexOf('result:');
    return i >= 0 ? rest.slice(i + 'result:'.length).trim() : '';
  }
  const isSecurity = (s) => /\b(security|safety)\b/i.test(s);

  function build(work) {
    const w = work && typeof work === 'object' ? work : {};
    const status = w.status && w.status.now ? w.status.now : 'unknown';
    const texts = Array.isArray(w.items) && w.items.length ? w.items.map((it) => String(it.text || '')) : Array.isArray(w.now) ? w.now.map(String) : [];
    const ids = Array.isArray(w.items) && w.items.length ? w.items.map((it) => it.id || null) : texts.map(() => null);
    const out = { status, updated: typeof w.updated === 'string' ? w.updated : null, cut: Boolean(w.cut), needs: [], rooms: [], care: [], done: [], total: texts.length };
    texts.forEach((text, i) => {
      const { state, rest } = split(text);
      const standing = STANDING_RE.exec(rest);
      if (standing) {
        // A project as a room: its own dated standing, never a percentage.
        out.rooms.push({ name: standing[1].trim(), as_of: standing[2], source: (standing[3] || '').trim(), summary: standing[4].trim(), id: ids[i] });
        return;
      }
      const row = { title: title(rest), text: rest, state, result: result(rest), security: isSecurity(rest), id: ids[i] };
      if (state === 'needs you') out.needs.push(row);
      else if (state === 'running' || state === 'in review') out.care.push(row);
      else if (state === 'done' || state === 'live' || state === 'merged') out.done.push(row);
    });
    // The newest standing per project wins; the list is kept newest first.
    const seen = new Set();
    out.rooms = out.rooms.filter((r) => { const k = r.name.toLowerCase(); if (seen.has(k)) return false; seen.add(k); return true; });
    return out;
  }

  // One honest sentence for the header. Not knowing is never calm.
  function headline(m) {
    if (m.status === 'unreadable') return "I can't read the work list right now, so I can't tell you what needs you. That is not the same as nothing.";
    if (m.status === 'missing') return 'There is no work list yet, so I have nothing to tell you about.';
    if (m.status !== 'ok') return 'Reading the work list…';
    const n = m.needs.length;
    const moving = m.care.length;
    const needs = n ? `${n === 1 ? 'One thing needs' : `${n} things need`} you.` : 'Nothing on the work list needs you.';
    const motion = moving ? ` ${moving === 1 ? 'One piece of work is' : `${moving} pieces of work are`} moving.` : '';
    return `${needs}${motion}`;
  }

  // Greeting by the hour; the name is the founder's, as in the concept.
  function greeting(date = new Date()) {
    const h = date.getHours();
    return h < 5 ? 'Good night' : h < 12 ? 'Good morning' : h < 17 ? 'Good afternoon' : 'Good evening';
  }

  // Rhythm (concept, 12-08): day → theme, season → warmth, weekend → quieter.
  const SEASONS = ['winter', 'winter', 'spring', 'spring', 'spring', 'summer', 'summer', 'summer', 'autumn', 'autumn', 'autumn', 'winter'];
  const WARMTH = { winter: -14, spring: -4, summer: 10, autumn: 4 };
  function rhythm(mode, date = new Date()) {
    const h = date.getHours(), season = SEASONS[date.getMonth()], wd = date.getDay(), weekend = wd === 0 || wd === 6;
    const part = h < 5 ? 'night' : h < 9 ? 'dawn' : h < 17 ? 'day' : h < 21 ? 'evening' : 'night';
    const theme = mode === 'auto' ? (part === 'dawn' || part === 'day' ? 'dune' : 'noir') : mode === 'dune' ? 'dune' : 'noir';
    const day = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'][wd];
    return {
      theme, season, part, weekend: weekend && mode === 'auto',
      warmth: mode === 'auto' ? WARMTH[season] : 0,
      caption: mode === 'auto' ? `AUTO · ${part} · ${day}${weekend ? ' (quiet)' : ''} · ${season} → ${theme.toUpperCase()}` : `${theme.toUpperCase()} · fixed`,
    };
  }

  const api = { build, headline, greeting, rhythm, split, title, result };
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.JarvisCockpitModel = api;
})(typeof window !== 'undefined' ? window : globalThis);
