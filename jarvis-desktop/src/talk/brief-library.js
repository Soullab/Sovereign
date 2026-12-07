'use strict';
// The Library: every brief JARVIS has drafted, kept so it can be browsed and
// reread (founder request 2026-12-07).
//
// What this is: a RECORD OF WHAT WAS DRAFTED. It is deliberately separate from
// the conversation. The conversation keeps only the newest 20 briefs and is
// deleted by "Start over"; the Library keeps briefs after that, up to
// MAX_ENTRIES, and "Start over" never touches it.
//
// What this is not: a way to send anything. It reads and records; it never
// opens, sends, resends or starts a brief. Opening a brief in Claude Code stays
// with talk-controller.openBrief, by id, on Kelly's click. The status shown
// beside each brief is read from the shared work list (shared-work.js, read
// only); nothing here writes that list.
//
// Every entry is re-validated with validateBrief on load, so an edited file
// cannot add an action, a URL or an approval; it can only hold briefs of the
// ordinary shape.

const SHAPE = require('./reply-shape.js');

// Oldest drop only past this bound.
const MAX_ENTRIES = 1000;
const ID_RE = /^b\d+-[a-z0-9]+$/;
const FALLBACK_TITLE = 'Work brief from JARVIS';
// shared-work.js reads at most this many items from now.md.
const WORK_LIST_READ_LIMIT = 40;
const MIN_TITLE_CHARS = 8;
const UNLISTED = 'Not on the work list yet';
const UNREADABLE = 'The work list can\'t be read right now';

const iso = (ms) => new Date(ms).toISOString();
function isoOrNull(v) {
  if (typeof v !== 'string' || !/^\d{4}-\d{2}-\d{2}T/.test(v)) return null;
  const ms = Date.parse(v);
  return Number.isFinite(ms) ? iso(ms) : null;
}

// A brief id is "b<n>-<base36 time>": the suffix is Date.now() when the brief
// was drafted. Used only to date briefs that were drafted before dates were kept.
function createdFromId(id) {
  const m = /^b\d+-([a-z0-9]+)$/.exec(String(id));
  if (!m) return null;
  const ms = parseInt(m[1], 36);
  return Number.isFinite(ms) && ms >= Date.UTC(2020, 0, 1) && ms < Date.UTC(2100, 0, 1) ? iso(ms) : null;
}

// ---- matching a brief to its item on the work list (read only) -------------
// Conservative by design: no match is better than a wrong match.
const norm = (s) => String(s ?? '').normalize('NFKC').toLowerCase().replace(/\*\*/g, '').replace(/[^\p{L}\p{N}]+/gu, ' ').trim();

function parseItem(text) {
  const t = String(text ?? '').trim();
  const m = /^\[([^\]]{1,30})\]\s*([\s\S]*)$/.exec(t);
  return m ? { state: m[1].trim().toLowerCase().replace(/\s+/g, ' '), body: m[2].trim() } : { state: null, body: t };
}

// The item's own title: the words before the first dash, colon, semicolon,
// separator dot or bracket.
function headOf(body) {
  const cut = /\s[—–-]{1,2}\s|\s[·|]\s|[:;]\s|\s\(/.exec(body);
  return cut ? body.slice(0, cut.index) : body;
}

// Returns the one item this title names, or null. Only the item's own title
// counts: it must equal the brief's title (case and punctuation aside). An item
// that merely starts with the same words is a different piece of work as far as
// this can tell, so it is not matched. A title that is too short, or is the
// generic fallback, names nothing; if more than one item has the title, nothing
// is chosen.
function matchItem(title, items) {
  const t = norm(title);
  if (t.length < MIN_TITLE_CHARS || t === norm(FALLBACK_TITLE)) return null;
  const hits = (Array.isArray(items) ? items : []).filter((it) => norm(headOf(parseItem(it && it.text).body)) === t);
  return hits.length === 1 ? hits[0] : null;
}

function statusOf(item) {
  const { state, body } = parseItem(item.text);
  const r = /\bresult:\s*(.*)$/i.exec(body);
  const result = r && r[1].trim() ? r[1].trim() : null;
  return { state: state || 'listed', label: state || 'on the work list', result, line: body };
}

function createBriefLibrary({ store = null, now = () => new Date(), max = MAX_ENTRIES } = {}) {
  let entries = [];     // oldest first, in the order drafted
  let seeded = false;
  let failed = false;   // the last save did not work

  function clean(list) {
    const out = [];
    const seen = new Set();
    for (const e of Array.isArray(list) ? list : []) {
      if (!e || typeof e !== 'object' || typeof e.id !== 'string' || !ID_RE.test(e.id) || seen.has(e.id)) continue;
      const brief = SHAPE.validateBrief(e.brief);
      if (!brief) continue;
      const opened = e.opened === true;
      seen.add(e.id);
      out.push({
        id: e.id, brief,
        created_at: isoOrNull(e.created_at) || createdFromId(e.id),
        opened, opened_at: opened ? isoOrNull(e.opened_at) : null,
      });
    }
    return out.slice(-max);
  }

  function persist() {
    if (!store) return true;
    try { failed = store.save({ seeded, entries }) === false; } catch { failed = true; }
    return !failed;
  }

  function load() {
    entries = []; seeded = false;
    let saved = null;
    try { saved = store ? store.load() : null; } catch { saved = null; }
    if (saved && typeof saved === 'object') {
      entries = clean(saved.entries);
      seeded = saved.seeded === true;
    }
  }

  // Once, when the app starts: the briefs already kept in the
  // saved conversation. Each is dated from its id. Briefs the conversation
  // marks as opened in Claude Code are marked opened here (when is not known).
  function seedOnce(conversation) {
    if (seeded) return false;
    const c = conversation && typeof conversation === 'object' ? conversation : {};
    const openedIds = new Set((Array.isArray(c.turns) ? c.turns : [])
      .filter((t) => t && t.who === 'jarvis' && t.opened === true && typeof t.brief_id === 'string').map((t) => t.brief_id));
    const have = new Set(entries.map((e) => e.id));
    const fromConversation = clean((Array.isArray(c.briefs) ? c.briefs : [])
      .filter((p) => Array.isArray(p) && p.length === 2 && !have.has(p[0]))
      .map(([id, brief]) => ({ id, brief, created_at: null, opened: openedIds.has(id), opened_at: null })));
    entries = [...fromConversation, ...entries].slice(-max);
    seeded = true;
    persist();
    return true;
  }

  // A brief JARVIS has just drafted. The same id is never recorded twice.
  function record(id, brief) {
    if (typeof id !== 'string' || !ID_RE.test(id) || entries.some((e) => e.id === id)) return false;
    const valid = SHAPE.validateBrief(brief);
    if (!valid) return false;
    // The same brief drafted again straight away is one entry, not two.
    const newest = entries[entries.length - 1];
    if (newest && JSON.stringify(newest.brief) === JSON.stringify(valid)) return false;
    entries = [...entries, { id, brief: valid, created_at: now().toISOString(), opened: false, opened_at: null }].slice(-max);
    return persist();
  }

  // Kelly opened this brief in Claude Code. Only the first time is kept.
  function markOpened(id) {
    const e = entries.find((x) => x.id === id);
    if (!e || e.opened) return false;
    e.opened = true; e.opened_at = now().toISOString();
    return persist();
  }

  // Newest first, each with its place on the work list. `work` is the result of
  // shared.read(), or null when the list cannot be read at all.
  function list(work) {
    const status = work && work.status ? work.status.now : 'unreadable';
    const readable = status === 'ok';
    const items = readable && Array.isArray(work.items) ? work.items : [];
    const order = entries.map((e, i) => ({ e, i }))
      .sort((a, b) => (Date.parse(b.e.created_at || '') || 0) - (Date.parse(a.e.created_at || '') || 0) || b.i - a.i)
      .map((x) => x.e);
    // One title, one item: when the same title was drafted more than once,
    // only the newest of them is matched; the older ones are not guessed at.
    const claimed = new Set();
    const out = order.map((e) => {
      const title = e.brief.title || FALLBACK_TITLE;
      const key = norm(e.brief.title);
      const eligible = !claimed.has(key);
      claimed.add(key);
      let st;
      if (!readable && status !== 'missing') st = { state: 'unreadable', label: UNREADABLE, result: null, line: null };
      else {
        const item = eligible ? matchItem(e.brief.title, items) : null;
        st = item ? statusOf(item) : { state: 'unlisted', label: UNLISTED, result: null, line: null };
      }
      return {
        id: e.id, title, created_at: e.created_at, opened: e.opened, opened_at: e.opened_at,
        status: st, brief: e.brief, markdown: SHAPE.briefMarkdown(e.brief),
      };
    });
    return {
      ok: true, entries: out,
      work_list: readable ? 'ok' : (status === 'missing' ? 'missing' : 'unreadable'),
      // Only the first items of the list are read; an unmatched brief may be further down.
      list_may_be_cut: readable && items.length >= WORK_LIST_READ_LIMIT,
      saved: !failed,
      // When this run moved an unreadable Library file aside, else null.
      set_aside_at: (store && store.setAsideAt) || null,
    };
  }

  load();
  return { seedOnce, record, markOpened, list, get size() { return entries.length; }, get saved() { return !failed; } };
}

module.exports = { createBriefLibrary, createdFromId, matchItem, parseItem, norm, MAX_ENTRIES, UNLISTED, UNREADABLE, FALLBACK_TITLE };
