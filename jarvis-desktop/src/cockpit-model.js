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
  // Presentation mode (show-ready build): what must never be on screen while
  // Kelly shows JARVIS to the team: security and safety, members and people's
  // access, credentials, machines and hosts, money, anything marked private.
  // Deliberately broad: a false hide costs nothing on stage; a false show
  // cannot be taken back.
  const PRIVATE_RE = new RegExp([
    'secur', 'safety', 'vulnerab', 'exploit', 'breach', 'incident', 'attack', 'abuse',
    'member', 'tester', 'invit', 'grant', 'access', 'admin', 'account', 'sign-?(up|in)', 'log-?in', 'e-?mail', 'phone',
    'credential', 'password', 'passkey', 'token', 'secret', 'api key', 'rotat',
    'host', 'server', 'ssh', 'minisforum', 'mac studio', 'ip address', 'localhost', 'database', 'migration', 'backup', 'restore',
    'private', 'personal', 'identity', 'confidential', 'consent', '\\bphi\\b', 'health', 'crisis', 'sanctuary', 'manuscript',
    'payment', 'invoice', 'expense', 'bank', 'salary', 'contract', 'legal', 'proton', 'kelly@',
    // Amounts of money, however written: $6.28, US$ 40, £12, 28 dollars, USD 5.
    '[$€£¥]\\s?\\.?\\d', '\\d\\s?(dollars?|bucks|cents?|usd|eur|euros?|gbp)\\b', '\\b(usd|eur|gbp)\\s?\\d',
  ].join('|'), 'i');
  const isPrivate = (s) => PRIVATE_RE.test(String(s || ''));
  // Engineering machinery stays off a team showing too (Kelly: GitHub,
  // terminals and governance off screen): links, issue and PR numbers,
  // commit hashes, merge windows, UTC clock times.
  const ENGINEERING_RE = /github|https?:\/\/|#\d{3,}|\bPR\b|\b[0-9a-f]{7,40}\b|\bmerged?\b|\bwindow \d|\d{2}:\d{2}(:\d{2})?Z|\bUTC\b|\bcommit|\bdeploy|\bCI\b|\.md\b/i;
  const unshowable = (s) => isPrivate(s) || ENGINEERING_RE.test(String(s || ''));

  // The picture as it may be shown to others: no needs-you list, no work in
  // motion, nothing private. An accomplished item shows by its title alone,
  // and only if nothing in its whole text is private. A room keeps its name
  // and date, and only the clauses of its standing that are each clean.
  function present(m) {
    const clean = (summary) => String(summary || '').split(/;\s+/).filter((c) => c.trim() && !unshowable(c)).join('; ');
    return {
      ...m,
      presentation: true,
      updated: m.updated,
      needs: [],
      care: [],
      done: m.done.filter((x) => !isPrivate(x.text) && !unshowable(x.title)).map((x) => ({ ...x, text: x.title, result: '' })),
      rooms: m.rooms.map((r) => {
        const summary = clean(r.summary);
        return { name: r.name, as_of: r.as_of, source: '', summary, withheld: !summary, id: r.id };
      }),
    };
  }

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

  // A project's room (show-ready build): everything the work list and the
  // decisions record say about it, and nothing else. A section with no
  // honest source on this Mac says so; it is never filled in.
  function room(work, name, presenting = false) {
    const m = build(work);
    const r = m.rooms.find((x) => x.name.toLowerCase() === String(name || '').toLowerCase());
    if (!r) return null;
    const refs = (r.source.match(/#\d{3,}/g) || []);
    const nameRe = new RegExp(r.name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/'/g, "['’]?"), 'i');
    const about = (t) => nameRe.test(t) || refs.some((ref) => new RegExp(`${ref}\\b`).test(t));
    const keep = (x) => !presenting || (!isPrivate(x.text) && !unshowable(x.title));
    const decisions = (Array.isArray(work && work.decisions) ? work.decisions : []).map(String).filter(about).reverse();
    const out = {
      name: r.name, as_of: r.as_of, source: r.source,
      standing: r.summary,
      active: [...m.needs, ...m.care].filter((x) => about(x.text) && keep(x)),
      done: m.done.filter((x) => about(x.text) && keep(x)),
      decisions: presenting ? decisions.filter((d) => !unshowable(d)) : decisions,
      // No source on this Mac yet for these; JARVIS says "not yet".
      vision: null, roadmap: null, library: null, people: null, milestone: null,
    };
    if (presenting) {
      const pr = present({ ...m, rooms: [r] }).rooms[0];
      out.standing = pr.summary; out.source = '';
      out.active = out.active.map((x) => ({ ...x, text: x.title, result: '' }));
      out.done = out.done.map((x) => ({ ...x, text: x.title, result: '' }));
    }
    return out;
  }

  // One honest sentence for the header. Not knowing is never calm.
  function headline(m) {
    if (m.presentation) return m.status === 'ok' ? 'Where our work stands, room by room.' : 'The work list cannot be read just now.';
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
  const MOOD = { noir: 'Clarity', dune: 'Presence', dusk: 'Dune' };
  function rhythm(mode, date = new Date()) {
    const h = date.getHours(), season = SEASONS[date.getMonth()], wd = date.getDay(), weekend = wd === 0 || wd === 6;
    const part = h < 5 ? 'night' : h < 9 ? 'dawn' : h < 17 ? 'day' : h < 21 ? 'evening' : 'night';
    // Auto (Kelly, 12-10): the bright Presence is too bright even by day, so
    // Auto runs on the warm, dark Dune from dawn through evening and Clarity at
    // night; Dune's light moves with the hour (part). Presence stays a choice.
    const theme = mode === 'auto' ? (part === 'night' ? 'noir' : 'dusk') : MOOD[mode] ? mode : 'noir';
    const day = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'][wd];
    return {
      theme, season, part, weekend: weekend && mode === 'auto',
      warmth: mode === 'auto' ? WARMTH[season] : 0,
      caption: mode === 'auto' ? `Auto · ${part} · ${day}${weekend ? ' (quiet)' : ''} · ${season} → ${MOOD[theme]}` : `${MOOD[theme]} · chosen`,
    };
  }

  const api = { build, room, present, isPrivate, unshowable, headline, greeting, rhythm, split, title, result };
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.JarvisCockpitModel = api;
})(typeof window !== 'undefined' ? window : globalThis);
